"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ExCircuit, ExFuse, Explorer } from "@/lib/explorer";
import Loading from "./Loading";
import { SOCKETS } from "@/lib/sockets";
import { outBit, stateHex, unpack, type Pin } from "@/lib/bits";
import { readableMemo } from "@/lib/plain";
import { short, OKLINK } from "@/lib/hooks";
import { runOnChain, castCall, CopyCmd } from "./RunCircuit";
import { ago, utc } from "./ExplorerView";
import { textZh } from "./m/MarketMobile";
import { useLang } from "@/lib/i18n";
import { decodeEventLog, type Address, type Hash } from "viem";
import { DEP, pub } from "@/lib/client-chain";
import { fuseboxRelayAbi } from "@/lib/abi";

const RELAY = (DEP as { relay?: { address: Address } }).relay?.address;
const isRelay = (a: string) => !!RELAY && a.toLowerCase() === RELAY.toLowerCase();

/** For a gasless payment (sent through FuseboxRelay): who signed each relayed decision, and who paid the gas. */
function useRelayed(tx: string, on: boolean) {
  const [r, setR] = useState<{ signers: Map<string, Address>; sender: Address } | null>(null);
  useEffect(() => {
    if (!on || !RELAY) return;
    let live = true;
    pub.getTransactionReceipt({ hash: tx as Hash }).then((rc) => {
      const signers = new Map<string, Address>();
      for (const l of rc.logs) {
        if (l.address.toLowerCase() !== RELAY.toLowerCase()) continue;
        try { const ev = decodeEventLog({ abi: fuseboxRelayAbi, data: l.data, topics: l.topics }); if (ev.eventName === "Relayed") signers.set(`${ev.args.wallet.toLowerCase()}:${ev.args.decisionId}`, ev.args.signer); } catch { /* other event */ }
      }
      if (live) setR({ signers, sender: rc.from });
    }).catch(() => {});
    return () => { live = false; };
  }, [tx, on]);
  return r;
}

type Replay = { state: "run" } | { state: "err" } | { state: "done"; matches: boolean; latches?: number[]; outs?: number[] };

/** Re-run one fuse of a recorded decision on TapeOut's processor. A fuse with memory is tried from every latch state. */
async function replay(c: ExCircuit, f: ExFuse): Promise<Replay> {
  const want = outBit(f.output);
  if (c.nState === 0) {
    const r = await runOnChain(c.processor, c.circuitId, f.input, 0);
    return { state: "done", matches: outBit(r.out) === want };
  }
  const outs = await Promise.all(Array.from({ length: 2 ** c.nState }, (_, s) => runOnChain(c.processor, c.circuitId, f.input, c.nState, s).then((r) => outBit(r.out))));
  const latches = outs.map((o, s) => (o === want ? s : -1)).filter((s) => s >= 0);
  return { state: "done", matches: latches.length > 0, latches, outs };
}

const STATUS_TXT: Record<string, [string, string]> = { pass: ["YES · 1", "是 · 1"], blew: ["NO · 0", "否 · 0"], failed: ["FAILED", "失败"], untrusted: ["UNTRUSTED", "不受信任"] };

function FuseCard({ f, c, i }: { f: ExFuse; c?: ExCircuit; i: number }) {
  const { t, zh } = useLang();
  const [r, setR] = useState<Replay>({ state: "run" });
  const run = () => { if (!c || f.output === "0x") return; setR({ state: "run" }); replay(c, f).then(setR).catch(() => setR({ state: "err" })); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(run, []);
  const pins = (SOCKETS[c?.socket ?? 0]?.pins ?? []) as readonly Pin[];
  const fields = c && pins.reduce((s, p) => s + p[1], 0) === c.nIn ? unpack(f.input, pins) : [];
  const ok = f.status === "pass";
  const canReplay = !!c && f.output !== "0x";
  return (
    <article className={`xd-fuse ${ok ? "ok" : "no"}`}>
      <header>
        <span className="m mute">{String(i + 1).padStart(2, "0")}</span>
        <h3 className="disp">{c ? <Link href={`/app/fuse/${c.fuseId}`}>{c.name}</Link> : t(`Fuse ${f.fuseId}`, `保险丝 ${f.fuseId}`)}</h3>
        <span className="m mute">{c ? t(`fuse ${c.fuseId} · circuit #${c.circuitId}${c.nState ? ` · ${c.nState} latch` : ""}`, `保险丝 ${c.fuseId} · 电路 #${c.circuitId}${c.nState ? ` · ${c.nState} 个锁存器` : ""}`) : ""}</span>
        <b className={`xp-v m ${ok ? "ok" : "no"}`}>{zh ? STATUS_TXT[f.status]?.[1] : STATUS_TXT[f.status]?.[0]}</b>
      </header>
      {fields.length > 0 && (
        <div className="xd-pins">
          {fields.map((p) => (
            <div key={p.name} className="m"><span className="lime">{p.name}</span><b>{p.value}</b><small className="mute">{textZh(p.say, zh)}</small></div>
          ))}
        </div>
      )}
      <div className="xd-bytes m"><span className="mute">{t("input", "输入")}</span><code>{f.input}</code><span className="mute">→ {t("output", "输出")}</span><code className={ok ? "lime" : "red"}>{f.output === "0x" ? "—" : f.output}</code></div>
      {canReplay && (
        <div className={`xd-replay m ${r.state === "done" ? (r.matches ? "ok" : "no") : ""}`}>
          {r.state === "run" && <span className="mute">{t("Re-running on TapeOut's processor…", "正在 TapeOut 的处理器上重新运行…")}</span>}
          {r.state === "err" && <span className="red">{t("X Layer didn't answer.", "X Layer 没有回应。")} <button className="lime" onClick={run}>{t("Try again", "重试")}</button></span>}
          {r.state === "done" && c && c.nState === 0 && (r.matches
            ? <span>{t(<>✓ Re-run just now: circuit #{c.circuitId} gives the same answer for these bits.</>, <>✓ 刚刚重新运行：电路 #{c.circuitId} 对这些比特给出相同的回答。</>)}</span>
            : <span className="red">{t("✗ The circuit answers differently today.", "✗ 电路今天的回答不同。")}</span>)}
          {r.state === "done" && c && c.nState > 0 && r.outs && (
            <span>
              {t("Re-run from every latch state: ", "从每种锁存器状态重新运行：")}
              {r.outs.map((o, s) => <span key={s} className={r.latches?.includes(s) ? "lime" : "mute"}>{t(`latch ${s} → ${o}`, `锁存器 ${s} → ${o}`)}{s < r.outs!.length - 1 ? " · " : ""}</span>)}
              <br />{r.matches ? t(`✓ The recorded answer is what circuit #${c.circuitId} gives with latch ${r.latches!.join(" or ")}. A fuse with memory answers from what it saw before.`, `✓ 记录的回答正是电路 #${c.circuitId} 在锁存器为 ${r.latches!.join(" 或 ")} 时给出的。有记忆的保险丝会根据之前看到的情况作答。`) : t("✗ No latch state reproduces the recorded answer.", "✗ 没有任何锁存器状态能重现记录的回答。")}
            </span>
          )}
        </div>
      )}
      {canReplay && c && <CopyCmd text={castCall(c.processor, c.circuitId, f.input, c.nState ? stateHex(r.state === "done" && r.latches?.length ? r.latches[0] : 0, c.nState) : undefined)} />}
    </article>
  );
}

export default function DecisionView({ tx }: { tx: string }) {
  const { t, zh } = useLang();
  const [data, setData] = useState<Explorer | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true, tries = 0;
    const load = () => fetch("/api/explorer").then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Explorer) => { if (live) setData(j); })
      .catch(() => { if (live) { setError(t("X Layer didn't answer. Retrying…", "X Layer 没有回应，正在重试…") as string); if (++tries < 5) setTimeout(load, 4000); } });
    load();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const relayed = useRelayed(tx, !!data?.decisions.some((d) => d.tx.toLowerCase() === tx && isRelay(d.agent)));
  const grid = <div className="grid" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>;
  if (!data) return <div className="page">{grid}<Loading label={t("Reading the decision from X Layer", "正在从 X Layer 读取这笔决策")} error={error} /></div>;
  const circuits = data.circuits;
  const rows = data.decisions.filter((d) => d.tx.toLowerCase() === tx).sort((x, y) => x.logIndex - y.logIndex);
  const byId = new Map(circuits.map((c) => [c.fuseId, c]));
  if (!rows.length) return (
    <div className="page xp">{grid}
      <section className="try-head">
        <h1 className="disp" data-a>{t(<>Not a Fusebox <span className="red">[decision]</span>.</>, <>不是 Fusebox <span className="red">[决策]</span>。</>)}</h1>
        <p data-a>{t("No Fusebox wallet made a payment decision in this transaction, or it's too new for the index. Give it a minute, or check it on OKLink.", "这笔交易里没有 Fusebox 钱包的付款决策，或者它太新，索引还没收录。稍等一分钟，或去 OKLink 上查看。")}</p>
      </section>
      <div className="fv-back m"><a className="lime" href={`${OKLINK}/tx/${tx}`} target="_blank" rel="noreferrer">{t("Open on OKLink ↗", "在 OKLink 上打开 ↗")}</a> · <Link className="lime" href="/app/explorer">{t("← Explorer", "← 浏览器")}</Link></div>
    </div>
  );
  return (
    <div className="page xp">
      {grid}
      {rows.map((d) => (
        <div key={d.logIndex}>
          <section className="try-head">
            <div className="m fv-eyebrow" data-a><span className="lime">[{t(`Decision ${d.id}`, `决策 ${d.id}`)}]</span> <span className="mute">{t(`wallet ${short(d.wallet)} · block ${d.block.toLocaleString("en-US")} · ${utc(d.time)} · ${ago(d.time, zh)}`, `钱包 ${short(d.wallet)} · 区块 ${d.block.toLocaleString("en-US")} · ${utc(d.time)} · ${ago(d.time, zh)}`)}</span></div>
            <h1 className="disp" data-a>{d.allowed ? t(<>Payment <span className="lime">[paid]</span>.</>, <>付款<span className="lime">[已放行]</span>。</>) : t(<>Payment <span className="red">[stopped]</span>.</>, <>付款<span className="red">[已拦截]</span>。</>)}</h1>
            <p data-a>{d.allowed
              ? t(`Every fuse on the line said yes, so ${Number(d.amount)} ${d.usdt0 ? "USD₮0" : "tokens"} went to the payee in this transaction.`, `线路上的每个保险丝都说“是”，所以 ${Number(d.amount)} ${d.usdt0 ? "USD₮0" : "代币"} 在这笔交易中付给了收款方。`)
              : t(`${d.fuses.filter((f) => f.status !== "pass").map((f) => byId.get(f.fuseId)?.name ?? `Fuse ${f.fuseId}`).join(" and ")} said no, so not a cent of the ${Number(d.amount)} ${d.usdt0 ? "USD₮0" : "tokens"} left the wallet. The decision is still on-chain, and every fuse that checked was paid.`, `${d.fuses.filter((f) => f.status !== "pass").map((f) => byId.get(f.fuseId)?.name ?? `保险丝 ${f.fuseId}`).join("、")} 说“否”，所以这 ${Number(d.amount)} ${d.usdt0 ? "USD₮0" : "代币"} 一分都没有离开钱包。决策仍然记录在链上，做出检查的每个保险丝都拿到了费用。`)}</p>
          </section>
          <div className="m kv xd-kv" data-a>
            <span>{t("Wallet", "钱包")}</span><span><Link className="lime" href={`/app/w/${d.wallet}`}>{short(d.wallet)}</Link> <small className="mute">{d.version}</small></span>
            {isRelay(d.agent) ? (() => {
              const signer = relayed?.signers.get(`${d.wallet.toLowerCase()}:${d.id}`);
              return <>
                <span>{t("Asked by (agent)", "发起者（智能体）")}</span><span>{signer ? <a href={`${OKLINK}/address/${signer}`} target="_blank" rel="noreferrer">{short(signer)} ↗</a> : "…"} <small className="lime">{t("gasless: signed, never sent", "免 gas：只签名，不发送")}</small></span>
                <span>{t("Sent by", "提交者")}</span><span><a href={`${OKLINK}/address/${d.agent}`} target="_blank" rel="noreferrer">FuseboxRelay ↗</a> <small className="mute">{relayed ? t(`gas paid by ${short(relayed.sender)}`, `gas 由 ${short(relayed.sender)} 支付`) : ""}</small></span>
              </>;
            })() : <>
            <span>{t("Asked by (agent)", "发起者（智能体）")}</span><span><a href={`${OKLINK}/address/${d.agent}`} target="_blank" rel="noreferrer">{short(d.agent)} ↗</a></span>
            </>}
            <span>{t("Payee", "收款方")}</span><span><a href={`${OKLINK}/address/${d.to}`} target="_blank" rel="noreferrer">{short(d.to)} ↗</a></span>
            <span>{t("Amount", "金额")}</span><span>{Number(d.amount)} {d.usdt0 ? "USD₮0" : short(d.token)}</span>
            <span>{t("Fees for the checks", "检查费用")}</span><span>{Number(d.fee)} USD₮0 <small className="mute">{t("(90% to the circuits' designers)", "（90% 归电路设计者）")}</small></span>
            <span>{t("Memo", "备注")}</span><span>{readableMemo(d.memo, zh) || "—"} <small className="mute">{t("(no fuse ever reads it)", "（任何保险丝都不会读取它）")}</small></span>
            <span>{t("Transaction", "交易")}</span><span><a href={`${OKLINK}/tx/${d.tx}`} target="_blank" rel="noreferrer">{d.tx.slice(0, 12)}…{d.tx.slice(-6)} ↗</a></span>
          </div>
          <div className="blockhead" data-a><h2 className="disp">{t("What each circuit was told", "每个电路收到了什么")}</h2><span className="m mute">{t("the wallet worked out every bit itself, on-chain", "每一位都由钱包在链上自行算出")}</span></div>
          <div className="xd-fuses" data-a>{d.fuses.map((f, i) => <FuseCard key={i} f={f} c={byId.get(f.fuseId)} i={i} />)}</div>
        </div>
      ))}
      <div className="fv-back m"><Link className="lime" href="/app/explorer">{t("← Every decision", "← 所有决策")}</Link></div>
    </div>
  );
}
