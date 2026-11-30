"use client";
import { useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { pub } from "@/lib/client-chain";
import { tapeoutProcessorAbi } from "@/lib/abi";
import { SOCKETS } from "@/lib/sockets";
import { outBit, pack, stateHex, bitsOf, type Pin } from "@/lib/bits";
import { textZh } from "./m/MarketMobile";
import { useLang } from "@/lib/i18n";

const RPC_PUBLIC = "https://rpc.xlayer.tech";
const MAX_CASES = 64;

/** The exact call, so anyone can repeat it outside Fusebox with Foundry's cast. */
export function castCall(processor: Address, circuitId: number, input: Hex, state?: Hex) {
  return state === undefined
    ? `cast call ${processor} "eval(uint256,bytes)(bytes)" ${circuitId} ${input} --rpc-url ${RPC_PUBLIC}`
    : `cast call ${processor} "step(uint256,bytes,bytes)(bytes,bytes)" ${circuitId} ${state} ${input} --rpc-url ${RPC_PUBLIC}`;
}

/** Ask TapeOut's processor on X Layer: eval for a plain circuit, step (from a given latch state) for one with memory. */
export async function runOnChain(processor: Address, circuitId: number, input: Hex, nState: number, state = 0): Promise<{ out: Hex; next?: Hex }> {
  if (nState === 0) return { out: await pub.readContract({ address: processor, abi: tapeoutProcessorAbi, functionName: "eval", args: [BigInt(circuitId), input] }) };
  const [next, out] = await pub.readContract({ address: processor, abi: tapeoutProcessorAbi, functionName: "step", args: [BigInt(circuitId), stateHex(state, nState), input] });
  return { out, next };
}

export function CopyCmd({ text }: { text: string }) {
  const { t } = useLang();
  const [done, setDone] = useState(false);
  return (
    <div className="rc-cmd">
      <code className="m">{text}</code>
      <button className="m" onClick={() => { navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); }}>{done ? t("Copied ✓", "已复制 ✓") : t("Copy", "复制")}</button>
    </div>
  );
}

const latchNames = (n: number, zh: boolean) => Array.from({ length: n }, (_, k) => (n === 1 ? (zh ? "锁存器" : "latch") : `${zh ? "锁存器" : "latch"} ${k + 1}`));

/**
 * "Run it on chain": set a fuse's inputs the way a wallet would and ask the real circuit on TapeOut's processor.
 * Read-only and free. Small circuits also get every case at once, straight from X Layer.
 */
export default function RunCircuit({ processor, circuitId, socket, nIn, nState }: { processor: Address; circuitId: number; socket: number; nIn: number; nState: number }) {
  const { t, zh } = useLang();
  const pins = useMemo<readonly Pin[]>(() => {
    const p = SOCKETS[socket]?.pins ?? [];
    return p.reduce((s, x) => s + x[1], 0) === nIn ? p : Array.from({ length: nIn }, (_, i) => [`in${i}`, 1, ""] as const);
  }, [socket, nIn]);
  const [vals, setVals] = useState<Record<string, number>>(() => Object.fromEntries(pins.map(([n]) => [n, 0])));
  const [latch, setLatch] = useState(0);
  const [res, setRes] = useState<{ input: Hex; out: number; next?: number; state?: Hex } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [table, setTable] = useState<{ fields: number[]; state: number; out: number; next?: number }[] | null>(null);
  const cases = 2 ** (nIn + nState);
  const input = pack(vals, pins);

  async function run() {
    setBusy(true); setErr(null);
    try {
      const r = await runOnChain(processor, circuitId, input, nState, latch);
      setRes({ input, out: outBit(r.out), next: r.next ? bitsOf(r.next, nState).reduce((v, b, k) => v | (b << k), 0) : undefined, state: nState ? stateHex(latch, nState) : undefined });
    } catch { setErr(t("X Layer didn't answer. Try again in a moment.", "X Layer 没有回应，请稍后再试。")); }
    setBusy(false);
  }
  async function runAll() {
    setBusy(true); setErr(null);
    try {
      const rows = await Promise.all(Array.from({ length: cases }, async (_, i) => {
        const state = i >> nIn, inBits = i & ((1 << nIn) - 1);
        const fields: number[] = []; let at = 0;
        for (const [, w] of pins) { fields.push((inBits >> at) & ((1 << w) - 1)); at += w; }
        const r = await runOnChain(processor, circuitId, pack(Object.fromEntries(pins.map(([n], k) => [n, fields[k]])), pins), nState, state);
        return { fields, state, out: outBit(r.out), next: r.next ? bitsOf(r.next, nState).reduce((v, b, k) => v | (b << k), 0) : undefined };
      }));
      setTable(rows);
    } catch { setErr(t("X Layer didn't answer. Try again in a moment.", "X Layer 没有回应，请稍后再试。")); }
    setBusy(false);
  }
  const set = (n: string, v: number) => { setVals((o) => ({ ...o, [n]: v })); setRes(null); };
  const ln = latchNames(nState, zh);

  return (
    <section className="rc" data-a>
      <div className="rc-head">
        <h2 className="m fv-h">{t(<>Run it on chain · <span className="lime">circuit #{circuitId}</span></>, <>在链上运行 · <span className="lime">电路 #{circuitId}</span></>)}</h2>
        <p className="m mute">{t(`Set the inputs a wallet would send, then ask the real circuit on TapeOut's processor on X Layer. A free, read-only ${nState ? "step" : "eval"} call: no wallet needed.`, `设置钱包会发送的输入，然后直接询问 X Layer 上 TapeOut 处理器里的真实电路。免费的只读 ${nState ? "step" : "eval"} 调用：无需钱包。`)}</p>
      </div>
      <div className="rc-grid">
        <div className="rc-pins">
          {pins.map(([n, w, say]) => (
            <label key={n} className="rc-pin" title={textZh(say, zh)}>
              <span className="m"><b className="lime">{n}</b> <small className="mute">{w === 1 ? t("1 bit", "1 位") : t(`${w} bits`, `${w} 位`)}</small></span>
              {w === 1
                ? <button type="button" className={`rc-bit m${vals[n] ? " on" : ""}`} onClick={() => set(n, vals[n] ? 0 : 1)} aria-pressed={!!vals[n]}>{vals[n] ?? 0}</button>
                : <input className="m" type="number" min={0} max={2 ** w - 1} value={vals[n] ?? 0} onChange={(e) => set(n, Math.max(0, Math.min(2 ** w - 1, Math.floor(Number(e.target.value) || 0))))} />}
              {say && <small className="rc-say">{textZh(say, zh)}</small>}
            </label>
          ))}
          {ln.map((name, k) => (
            <label key={name} className="rc-pin st">
              <span className="m"><b>{name}</b> <small className="mute">{t("memory", "记忆")}</small></span>
              <button type="button" className={`rc-bit m${(latch >> k) & 1 ? " on" : ""}`} onClick={() => { setLatch((s) => s ^ (1 << k)); setRes(null); }} aria-pressed={!!((latch >> k) & 1)}>{(latch >> k) & 1}</button>
              <small className="rc-say">{t("what the circuit remembers from earlier payments", "电路从之前的付款中记住的内容")}</small>
            </label>
          ))}
        </div>
        <div className="rc-run">
          <div className="m mute rc-k">{t("Input bytes", "输入字节")}</div>
          <code className="m rc-hex">{input}{nState ? <span className="mute"> · {t("state", "状态")} {stateHex(latch, nState)}</span> : null}</code>
          <button className="btn lime" onClick={run} disabled={busy}><span>{busy ? t("Asking X Layer…", "正在询问 X Layer…") : t("Run on X Layer", "在 X Layer 上运行")}</span><span className="k">→</span></button>
          {res && (
            <div className={`rc-out ${res.out ? "ok" : "no"}`}>
              <b className="disp">{res.out ? t("1 · lets it through", "1 · 放行") : t("0 · stops it", "0 · 拦截")}</b>
              {res.next !== undefined && <span className="m">{t(`latch after: ${res.next}`, `之后的锁存器：${res.next}`)}</span>}
              <span className="m mute">{t("answered by TapeOut's processor on X Layer", "由 X Layer 上 TapeOut 的处理器给出")}</span>
            </div>
          )}
          {res && <CopyCmd text={castCall(processor, circuitId, res.input, res.state)} />}
          {err && <p className="m red">{err}</p>}
        </div>
      </div>
      {cases <= MAX_CASES && (
        <div className="rc-all">
          <button className="btn line m" onClick={runAll} disabled={busy}>{t(`Run all ${cases} cases on X Layer`, `在 X Layer 上运行全部 ${cases} 种情况`)}</button>
          {table && (
            <div className="tbl-w" tabIndex={0} role="region" aria-label={t("Every case", "所有情况")}>
              <table className="tbl rc-tbl">
                <thead><tr>{pins.map(([n]) => <th key={n}>{n}</th>)}{ln.map((n) => <th key={n}>{n}</th>)}<th>{t("Answer", "结果")}</th>{nState ? <th>{t("Latch after", "之后的锁存器")}</th> : null}</tr></thead>
                <tbody>{table.map((r, i) => (
                  <tr key={i}>
                    {r.fields.map((v, k) => <td key={k} className="m">{v}</td>)}
                    {ln.map((_, k) => <td key={k} className="m mute">{(r.state >> k) & 1}</td>)}
                    <td className={`m ${r.out ? "lime" : "red"}`}>{r.out ? t("1 pays", "1 放行") : t("0 stopped", "0 拦截")}</td>
                    {nState ? <td className="m mute">{r.next}</td> : null}
                  </tr>
                ))}</tbody>
              </table>
              <p className="m mute fv-note">{t(`Every row came from X Layer just now: ${cases} live calls to circuit #${circuitId}, the whole truth table.`, `每一行都刚刚来自 X Layer：对电路 #${circuitId} 的 ${cases} 次实时调用，就是完整的真值表。`)}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
