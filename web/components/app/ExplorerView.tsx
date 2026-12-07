"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Explorer, ExDecision } from "@/lib/explorer";
import certs from "@/lib/certificates.json";
import { short, fmt, OKLINK } from "@/lib/hooks";
import Loading from "./Loading";
import { useLang } from "@/lib/i18n";
import { DEP } from "@/lib/client-chain";

const RELAY = ((DEP as { relay?: { address: string } }).relay?.address ?? "").toLowerCase();

const C = certs as Record<string, { keccak256: string; proved: boolean }>;
const PAGE = 25;

export function ago(ts: number, zh: boolean) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 90) return zh ? `${s} 秒前` : `${s}s ago`;
  if (s < 5400) return zh ? `${Math.round(s / 60)} 分钟前` : `${Math.round(s / 60)}m ago`;
  if (s < 129600) return zh ? `${Math.round(s / 3600)} 小时前` : `${Math.round(s / 3600)}h ago`;
  return zh ? `${Math.round(s / 86400)} 天前` : `${Math.round(s / 86400)}d ago`;
}
export const utc = (ts: number) => new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
const money = (v: string) => { const n = Number(v); return n === 0 ? "0" : String(Number(n.toFixed(n < 0.01 ? 4 : 2))); };

/** The fuse chips of one decision: one square per fuse on the wallet's line, lime when it said yes, red when it said no. */
export function FuseChips({ d, names }: { d: ExDecision; names: Map<number, string> }) {
  return (
    <span className="xp-chips">
      {d.fuses.map((f, i) => <i key={i} className={f.status === "pass" ? "ok" : "no"} title={`${names.get(f.fuseId) ?? `fuse ${f.fuseId}`}: ${f.status === "pass" ? "yes" : f.status}`} />)}
    </span>
  );
}

export default function ExplorerView({ initial }: { initial: Explorer | null }) {
  const { t, zh } = useLang();
  const router = useRouter();
  const [data, setData] = useState<Explorer | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "paid" | "stopped">("all");
  const [by, setBy] = useState<number | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [miss, setMiss] = useState(false);
  const [n, setN] = useState(PAGE);

  useEffect(() => {
    let live = true;
    const load = () => fetch("/api/explorer").then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((j: Explorer) => { if (live) { setData(j); setError(null); } }).catch(() => { if (live) setError(t("X Layer didn't answer. Retrying…", "X Layer 没有回应，正在重试…") as string); });
    if (!initial) load();
    const id = setInterval(load, 30_000);
    return () => { live = false; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const names = useMemo(() => new Map((data?.circuits ?? []).map((c) => [c.fuseId, c.name])), [data]);
  const rows = useMemo(() => (data?.decisions ?? []).filter((d) =>
    (filter === "all" || (filter === "paid" ? d.allowed : !d.allowed))
    && (by === null || d.fuses.some((f) => f.fuseId === by && f.status !== "pass"))
    && (who === null || [d.wallet, d.agent, d.to].some((a) => a.toLowerCase() === who))), [data, filter, by, who]);

  function search(e: React.FormEvent) {
    e.preventDefault();
    const s = q.trim();
    setMiss(false);
    if (!data || !s) return;
    if (/^0x[0-9a-fA-F]{64}$/.test(s)) { router.push(`/app/explorer/tx/${s.toLowerCase()}`); return; }
    if (/^0x[0-9a-fA-F]{40}$/.test(s)) {
      const a = s.toLowerCase();
      if (data.wallets.some((w) => w.address.toLowerCase() === a)) { router.push(`/app/w/${s}`); return; }
      if (data.decisions.some((d) => d.agent.toLowerCase() === a || d.to.toLowerCase() === a)) { setWho(a); setFilter("all"); setBy(null); setN(PAGE); return; }
      setMiss(true); return;
    }
    const num = s.match(/^(?:#|circuit\s*#?|电路\s*#?)?\s*(\d{1,6})$/i);
    if (num) {
      const k = Number(num[1]);
      const c = data.circuits.find((x) => x.circuitId === k) ?? data.circuits.find((x) => x.fuseId === k);
      if (c) { router.push(`/app/fuse/${c.fuseId}#run`); return; }
    }
    setMiss(true);
  }

  const grid = <div className="grid" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>;
  const head = (block?: number) => (
      <section className="try-head">
        <div className="m fv-eyebrow" data-a><span className="lime">[{t("Explorer", "浏览器")}]</span> <span className="mute">{block ? t(`X Layer mainnet · block ${block.toLocaleString("en-US")} · live`, `X Layer 主网 · 区块 ${block.toLocaleString("en-US")} · 实时`) : t("X Layer mainnet · reading…", "X Layer 主网 · 读取中…")}</span></div>
        <h1 className="disp" data-a>{t(<>Fusebox <span className="lime">[explorer]</span>.</>, <>Fusebox <span className="lime">[浏览器]</span>。</>)}</h1>
        <p data-a>{t("Every payment any Fusebox wallet's agent has asked for, paid or stopped. Open one to see the exact bits each circuit was given and what it answered, then re-run it against TapeOut's processor yourself.", "每一个 Fusebox 钱包的智能体发起过的每一笔付款，无论放行还是拦截。打开任意一笔，就能看到每个电路收到的确切比特和它的回答，还能亲自在 TapeOut 的处理器上重新运行。")}</p>
      </section>
  );
  if (!data) return <div className="page xp">{grid}{head()}<Loading inline label={t("Reading every Fusebox decision from X Layer", "正在从 X Layer 读取每一笔 Fusebox 决策")} error={error} /></div>;
  const T = data.totals;
  return (
    <div className="page xp">
      {grid}
      {head(data.block)}

      <section className="stats m mute" data-a>
        <div>{t("Wallets", "钱包")}<b>{T.wallets}{T.outside ? <small>{t(`${T.outside} outside`, `外部 ${T.outside}`)}</small> : null}</b></div>
        <div>{t("Payments decided", "已决策付款")}<b>{T.decisions}</b></div>
        <div>{t("Paid", "放行")}<b className="lime">{T.paid}</b></div>
        <div>{t("Stopped", "拦截")}<b className="red">{T.stopped}</b></div>
        <div>{t("Paid out", "已付出")}<b>{money(T.volume)}<small>USD₮0</small></b></div>
        <div>{t("Earned by designers", "设计者收益")}<b>{Number(T.designers).toFixed(4)}<small>USD₮0</small></b></div>
      </section>

      <form className="xp-search" onSubmit={search} data-a role="search">
        <input className="m" value={q} onChange={(e) => { setQ(e.target.value); setMiss(false); }} placeholder={t("Wallet, agent or payee address · transaction hash · circuit #21", "钱包、智能体或收款方地址 · 交易哈希 · 电路 #21") as string} aria-label={t("Search the explorer", "搜索浏览器") as string} spellCheck={false} />
        <button className="btn lime" type="submit"><span>{t("Find", "查找")}</span><span className="k">→</span></button>
        {miss && <p className="m red xp-miss">{t("Nothing in Fusebox matches that. Wallets, agents, payees, transaction hashes and circuit numbers work.", "Fusebox 里没有匹配的结果。可以搜索钱包、智能体、收款方、交易哈希和电路编号。")}</p>}
      </form>

      <div className="blockhead" data-a>
        <h2 className="disp">{t("Every decision", "每一次决策")}</h2>
        <div className="xp-filters m" role="group" aria-label={t("Filter decisions", "筛选决策") as string}>
          {(["all", "paid", "stopped"] as const).map((k) => (
            <button key={k} className={filter === k ? "on" : ""} onClick={() => { setFilter(k); setN(PAGE); }} aria-pressed={filter === k}>
              {k === "all" ? t(`All ${T.decisions}`, `全部 ${T.decisions}`) : k === "paid" ? t(`Paid ${T.paid}`, `放行 ${T.paid}`) : t(`Stopped ${T.stopped}`, `拦截 ${T.stopped}`)}
            </button>
          ))}
          <select value={by ?? ""} onChange={(e) => { setBy(e.target.value ? Number(e.target.value) : null); setN(PAGE); }} aria-label={t("Stopped by which fuse", "被哪个保险丝拦截") as string}>
            <option value="">{t("Stopped by any fuse", "被任意保险丝拦截")}</option>
            {data.circuits.filter((c) => c.stopped > 0).map((c) => <option key={c.fuseId} value={c.fuseId}>{t(`${c.name} · ${c.stopped}`, `${c.name} · ${c.stopped}`)}</option>)}
          </select>
        </div>
      </div>
      {who && <p className="m xp-who">{t(<>Showing decisions involving <b className="lime">{short(who)}</b></>, <>仅显示涉及 <b className="lime">{short(who)}</b> 的决策</>)} · <button className="lime" onClick={() => setWho(null)}>{t("show all", "显示全部")}</button></p>}

      <div className="xp-feed" data-a>
        <div className="xp-row xp-th m">
          <span>{t("When", "时间")}</span><span>{t("Result", "结果")}</span><span>{t("Amount", "金额")}</span><span>{t("Wallet", "钱包")}</span><span>{t("Payee", "收款方")}</span><span>{t("Fuses", "保险丝")}</span><span />
        </div>
        {rows.slice(0, n).map((d) => (
          <Link key={`${d.tx}-${d.logIndex}`} href={`/app/explorer/tx/${d.tx}`} className="xp-row">
            <span className="m mute" title={utc(d.time)}>{ago(d.time, zh)}</span>
            <span><b className={`xp-v m ${d.allowed ? "ok" : "no"}`}>{d.allowed ? t("PAID", "放行") : t("STOPPED", "拦截")}</b></span>
            <span className="m">{money(d.amount)} <small className="mute">{d.usdt0 ? "USD₮0" : "token"}</small>{RELAY && d.agent.toLowerCase() === RELAY ? <small className="xp-gasless" title={t("Signed by the agent, sent through FuseboxRelay: the agent paid no gas", "由智能体签名、经 FuseboxRelay 提交：智能体没有支付 gas") as string}>{t("gasless", "免 gas")}</small> : null}</span>
            <span className="m">{short(d.wallet)} <small className="mute">{d.version}</small></span>
            <span className="m mute">{short(d.to)}</span>
            <span><FuseChips d={d} names={names} />{!d.allowed && <small className="m red xp-why">{d.fuses.filter((f) => f.status !== "pass").map((f) => names.get(f.fuseId) ?? `#${f.fuseId}`).join(", ")}</small>}</span>
            <span className="m lime xp-go">{t("Inspect →", "查看 →")}</span>
          </Link>
        ))}
        {!rows.length && <p className="m mute xp-empty">{t("No decisions match.", "没有匹配的决策。")}</p>}
      </div>
      {rows.length > n && <button className="btn line m xp-more" onClick={() => setN((x) => x + PAGE)}>{t(`Show ${Math.min(PAGE, rows.length - n)} more`, `再显示 ${Math.min(PAGE, rows.length - n)} 条`)}</button>}

      <div className="blockhead" data-a><h2 className="disp">{t("Circuits", "电路")}</h2><span className="m mute">{t("every fuse is a TapeOut circuit on X Layer", "每个保险丝都是 X Layer 上的一个 TapeOut 电路")}</span></div>
      <div className="tbl-w" data-a tabIndex={0} role="region" aria-label={t("Circuits", "电路") as string}>
        <table className="tbl xp-circ">
          <thead><tr><th>{t("Fuse", "保险丝")}</th><th>{t("Circuit", "电路")}</th><th style={{ textAlign: "right" }}>{t("Gates", "门数")}</th><th style={{ textAlign: "right" }}>{t("Decisions", "决策")}</th><th style={{ textAlign: "right" }}>{t("Stopped", "拦截")}</th><th style={{ textAlign: "right" }}>{t("Earned", "收益")}</th><th>{t("Proof", "证明")}</th><th /></tr></thead>
          <tbody>{data.circuits.map((c) => {
            const cert = C[String(c.fuseId)];
            const proved = !!cert?.proved && cert.keccak256.toLowerCase() === c.netlistHash.toLowerCase();
            return (
              <tr key={c.fuseId}>
                <td><Link className="lime" href={`/app/fuse/${c.fuseId}`}>{c.name}</Link> <small className="m mute">#{c.fuseId}{c.original ? "" : t(" · alternative design", " · 替代设计")}</small></td>
                <td className="m">#{c.circuitId}</td>
                <td className="num">{c.gates}{c.nState ? <small className="mute" title={t("Bits of memory the wallet keeps for this circuit between payments (e.g. a blown Breaker)", "钱包在两次付款之间为这个电路保存的记忆位（比如已熔断的 Breaker）")}> {t(`+ ${c.nState} memory bit${c.nState > 1 ? "s" : ""}`, `+ ${c.nState} 个记忆位`)}</small> : null}</td>
                <td className="num">{c.decisions}</td>
                <td className={`num${c.stopped ? " red" : ""}`}>{c.stopped}</td>
                <td className="num">{Number(c.lifetimeEarned).toFixed(4)}</td>
                <td className={`m ${proved ? "lime" : "mute"}`}>{proved ? t("✓ every input", "✓ 全部输入") : "—"}</td>
                <td className="m"><Link className="lime" href={`/app/fuse/${c.fuseId}#run`}>{t("Run it →", "运行 →")}</Link></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>

      <div className="blockhead" data-a><h2 className="disp">{t("Wallets", "钱包")}</h2><span className="m mute">{t("made by Fusebox's factories, newest first · team = our own demo and test wallets", "由 Fusebox 工厂创建，最新的在前 · 团队 = 我们自己的演示与测试钱包")}</span></div>
      <div className="xp-wallets" data-a>
        {data.wallets.map((w) => (
          <Link key={w.address} href={`/app/w/${w.address}`} className="xp-w m">
            <span>{short(w.address)} <small className="mute">{w.version}</small>{w.team ? <small className="xp-team">{t("team", "团队")}</small> : <small className="xp-out">{t("outside", "外部")}</small>}</span>
            <span className="mute">{t(`${w.decisions} decisions`, `${w.decisions} 次决策`)}{w.stopped ? <> · <span className="red">{t(`${w.stopped} stopped`, `拦截 ${w.stopped} 笔`)}</span></> : null}</span>
          </Link>
        ))}
      </div>
      <p className="proof m" data-a>{t(<>Read from the Decision events Fusebox wallets emit on X Layer. Every row links to its transaction, so you can check it on <a className="lime" href={OKLINK} target="_blank" rel="noreferrer">OKLink ↗</a> too. Fees paid by all checks so far: {fmt(T.fees, 4)} USD₮0, {100 - T.protocolBps / 100}% to designers.</>, <>读取自 Fusebox 钱包在 X Layer 上发出的 Decision 事件。每一行都链接到它的交易，你也可以在 <a className="lime" href={OKLINK} target="_blank" rel="noreferrer">OKLink ↗</a> 上核对。目前所有检查支付的费用：{fmt(T.fees, 4)} USD₮0，其中 {100 - T.protocolBps / 100}% 归设计者。</>)}</p>
    </div>
  );
}
