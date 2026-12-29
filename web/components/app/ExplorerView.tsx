"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Explorer, ExDecision } from "@/lib/explorer";
import certs from "@/lib/certificates.json";
import { short, fmt, OKLINK } from "@/lib/hooks";
import Loading from "./Loading";
import { useLang } from "@/lib/i18n";
import { DEP } from "@/lib/client-chain";
import { gsap, reduced } from "@/lib/gsap";
import Skyline, { type Day } from "@/components/kit/Skyline";
import NumFlow from "@/components/kit/NumFlow";
import "@/app/app/v2-build.css";

const RELAY = ((DEP as { relay?: { address: string } }).relay?.address ?? "").toLowerCase();

/** A filled circle with a tick (paid) or a cross (stopped): the status mark that settles at the row's right edge. */
function Mark({ ok }: { ok: boolean }) {
  return <svg className="bx-mark" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" />{ok ? <path d="M4.6 8.2l2.3 2.3 4.6-4.8" /> : <path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" />}</svg>;
}

/**
 * One decision, folding open into its details (after @nickpyl's "Transaction status that expands into details" on
 * Kites Motion). A row that just arrived settles first: its fuse checks show, then fold away while the mark runs from
 * left to right across its own word and stops at the right edge. "Show details" grows the row by its hidden lines, which
 * fade in 45 ms apart once the edge has passed them; only the word Show/Hide changes, rolling up through a 3 px blur.
 */
function TxRow({ d, names, fresh }: { d: ExDecision; names: Map<number, string>; fresh: number }) {
  const { t, zh } = useLang();
  const [open, setOpen] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const gasless = RELAY && d.agent.toLowerCase() === RELAY;
  const blocked = d.fuses.filter((f) => f.status !== "pass");
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    if (first.current) { first.current = false; gsap.set(el, { height: 0, display: "none" }); return; }
    const lines = el.querySelectorAll(".bx-line");
    gsap.killTweensOf([el, ...lines]);
    if (reduced()) {
      if (open) { gsap.set(el, { display: "block" }); gsap.fromTo(el, { height: 0, opacity: 0 }, { height: "auto", opacity: 1, duration: 0.15, ease: "none" }); gsap.set(lines, { opacity: 1 }); }
      else gsap.to(el, { height: 0, opacity: 0, duration: 0.15, ease: "none", onComplete: () => { gsap.set(el, { display: "none" }); } });
      return;
    }
    if (open) {
      gsap.set(el, { display: "block", opacity: 1 });
      gsap.to(el, { height: "auto", duration: 0.42, ease: "expo.out" });
      gsap.fromTo(lines, { opacity: 0 }, { opacity: 1, duration: 0.22, stagger: 0.045, delay: 0.08, ease: "power1.out" });
    } else {
      gsap.to([...lines].reverse(), { opacity: 0, duration: 0.12, stagger: 0.02 });
      gsap.to(el, { height: 0, duration: 0.33, ease: "expo.out", delay: 0.05, onComplete: () => { gsap.set(el, { display: "none" }); } });
    }
  }, [open]);
  // a fresh row: the checks are visible for a beat, then fold into the final word as the mark runs across it
  useLayoutEffect(() => {
    const r = row.current;
    if (fresh < 0 || !r || reduced()) return;
    const steps = r.querySelector(".bx-steps"), word = r.querySelector(".bx-word"), mark = r.querySelector(".bx-st .bx-mark");
    const tl = gsap.timeline({ delay: 0.25 + fresh * 0.09 });
    tl.set(steps, { opacity: 1 }).set(word, { opacity: 0, x: -14 }).set(mark, { x: -56, opacity: 0 })
      .from(steps!.children, { opacity: 0, y: 4, duration: 0.18, stagger: 0.05 })
      .to(steps, { opacity: 0, duration: 0.06 }, "+=0.35")
      .to(mark, { opacity: 1, duration: 0.08 }, "<")
      .to(word, { opacity: 1, x: 0, duration: 0.42, ease: "back.out(1.1)" }, "<")
      .to(mark, { x: 0, duration: 0.36, ease: "back.out(1.25)" }, "<");
    return () => { tl.kill(); gsap.set([steps, word, mark], { clearProps: "all" }); };
  }, [fresh]);
  const word = d.allowed ? t("Paid", "放行") : t("Stopped", "拦截");
  return (
    <div className={`bx-tx${open ? " open" : ""}${d.allowed ? " ok" : " no"}`} ref={row}>
      <div className="bx-r" onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button")) setOpen((o) => !o); }}>
        <span className="bx-when" title={utc(d.time)}>{ago(d.time, zh)}</span>
        <span className="bx-st">
          <span className="bx-steps" aria-hidden="true">{d.fuses.map((f, i) => <i key={i} className={f.status === "pass" ? "ok" : "no"} />)}<em>{t(`${d.fuses.length} checks`, `${d.fuses.length} 项检查`)}</em></span>
          <span className="bx-word">{word}</span><Mark ok={d.allowed} />
        </span>
        <span className="bx-amt">{money(d.amount)} <small>{d.usdt0 ? "USD₮0" : t("token", "代币")}</small>{gasless ? <small className="bx-gasless" title={t("Signed by the agent, sent through FuseboxRelay: the agent paid no gas", "由智能体签名、经 FuseboxRelay 提交：智能体没有支付 gas") as string}>{t("Gasless", "免 gas")}</small> : null}</span>
        <span className="bx-path m"><span>{short(d.wallet)}</span><svg viewBox="0 0 24 8" aria-hidden="true"><path d="M0 4h21M18 1l3 3-3 3" /></svg><span className="mute">{short(d.to)}</span></span>
        <span className="bx-fz"><FuseChips d={d} names={names} />{!d.allowed && <small className="red">{blocked.map((f) => names.get(f.fuseId) ?? `#${f.fuseId}`).join(", ")}</small>}</span>
        <button className="bx-more-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="bx-sw" aria-hidden="true"><span className={open ? "" : "on"}>{t("Show", "展开")}</span><span className={open ? "on" : ""}>{t("Hide", "收起")}</span></span>
          <span className="bx-sw-w">{t("details", "详情")}</span>
          <span className="sr">{open ? t("Hide details", "收起详情") : t("Show details", "展开详情")}</span>
        </button>
      </div>
      <div className="bx-body" ref={body}>
        <div className="bx-in">
          <div className="bx-fuses">
            <div className="bx-line bx-fline bx-fh"><span /><span>{t("Fuse", "保险丝")}</span><span>{t("Bits it was given", "收到的比特")}</span><span>{t("Answer", "回答")}</span><span /></div>
            {d.fuses.map((f, i) => (
              <div className="bx-line bx-fline" key={i}>
                <span className={`bx-dot ${f.status === "pass" ? "ok" : "no"}`} />
                <span className="bx-fn"><Link href={`/app/fuse/${f.fuseId}`}>{names.get(f.fuseId) ?? t(`Fuse ${f.fuseId}`, `保险丝 ${f.fuseId}`)}</Link></span>
                <code>{f.input}</code>
                <code className={f.status === "pass" ? "lime" : "red"}>{f.output}</code>
                <span className={f.status === "pass" ? "lime" : "red"}>{f.status === "pass" ? t("Let it through", "放行") : f.status === "blew" ? t("Blew", "熔断") : f.status === "failed" ? t("Failed to answer", "未能回答") : t("Untrusted", "不可信")}</span>
              </div>
            ))}
          </div>
          <div className="bx-kv">
            {d.memo ? <div className="bx-line"><span>{t("Agent's memo", "智能体备注")}</span><span>{d.memo}</span></div> : null}
            <div className="bx-line"><span>{t("Fees for the checks", "检查费用")}</span><span>{money(d.fee)} USD₮0</span></div>
            <div className="bx-line"><span>{t("Agent", "智能体")}</span><span className="m">{short(d.agent)}</span></div>
            <div className="bx-line"><span>{t("Block", "区块")}</span><span className="m">{d.block.toLocaleString("en-US")}</span></div>
            <div className="bx-line"><span>{t("Time", "时间")}</span><span className="m">{utc(d.time)}</span></div>
            <div className="bx-line bx-go"><Link className="btn lime" href={`/app/explorer/tx/${d.tx}`}><span>{t("Open and re-run it", "打开并重新运行")}</span><span className="k">→</span></Link><a href={`${OKLINK}/tx/${d.tx}`} target="_blank" rel="noreferrer">{t("On OKLink ↗", "在 OKLink 查看 ↗")}</a></div>
          </div>
        </div>
      </div>
    </div>
  );
}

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

  // decisions per day for the skyline; the array only changes when a day's numbers do, so a poll doesn't rebuild it
  const dayList = useMemo<Day[]>(() => {
    const m = new Map<number, Day>();
    for (const d of data?.decisions ?? []) { const k = Math.floor(d.time / 86400); const x = m.get(k) ?? { day: k, paid: 0, stopped: 0 }; if (d.allowed) x.paid++; else x.stopped++; m.set(k, x); }
    return [...m.values()].sort((a, b) => a.day - b.day);
  }, [data]);
  const dayKey = JSON.stringify(dayList);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const days = useMemo(() => dayList, [dayKey]);
  // rows that just arrived play their status settling (the first few on the first load, then whatever a poll brings)
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const seenKeys = useRef<Set<string> | null>(null);
  const lastData = useRef<Explorer | null>(null);
  useEffect(() => {
    if (!data || lastData.current === data) return;
    lastData.current = data;
    const keys = data.decisions.map((d) => `${d.tx}-${d.logIndex}`);
    const prev = seenKeys.current;
    seenKeys.current = new Set(keys);
    setFresh(new Set(prev ? keys.filter((x) => !prev.has(x)) : keys.slice(0, 8)));
  }, [data]);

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

  const head = (block?: number) => (
      <section className="try-head">
        <h1 className="disp" data-a>{t(<>Fusebox <span className="hl">explorer</span>.</>, <>Fusebox <span className="hl">浏览器</span>。</>)}</h1>
        <div data-a>
          <p>{t("Every payment any Fusebox wallet's agent has asked for, paid or stopped. Open one to see the exact bits each circuit was given and what it answered, then re-run it against TapeOut's processor yourself.", "每一个 Fusebox 钱包的智能体发起过的每一笔付款，无论放行还是拦截。打开任意一笔，就能看到每个电路收到的确切比特和它的回答，还能亲自在 TapeOut 的处理器上重新运行。")}</p>
          <p className="bx-live"><i aria-hidden="true" />{block ? t(`Live on X Layer mainnet, block ${block.toLocaleString("en-US")}`, `X Layer 主网实时，区块 ${block.toLocaleString("en-US")}`) : t("Reading X Layer mainnet", "正在读取 X Layer 主网")}</p>
        </div>
      </section>
  );
  if (!data) return <div className="page xp bd-explorer">{head()}<Loading inline label={t("Reading every Fusebox decision from X Layer", "正在从 X Layer 读取每一笔 Fusebox 决策")} error={error} /></div>;
  const T = data.totals;
  const paidShare = T.decisions ? T.paid / T.decisions : 0;
  return (
    <div className="page xp bd-explorer">
      {head(data.block)}

      <section className="bx-over" data-a>
        <div className="bx-sky">
          <h2 className="bx-h">{t("Decisions per day", "每天的决策")}</h2>
          <Skyline days={days} zh={zh} />
        </div>
        <div className="bx-nums">
          <div className="bx-big"><span>{t("Payments decided", "已决策付款")}</span><b><NumFlow value={T.decisions} /></b></div>
          <div className="bx-split">
            <div><span>{t("Paid", "放行")}</span><b className="lime"><NumFlow value={T.paid} /></b></div>
            <div><span>{t("Stopped", "拦截")}</span><b className="red"><NumFlow value={T.stopped} /></b></div>
            <div className="bx-bar" aria-hidden="true"><i style={{ "--s": paidShare } as React.CSSProperties} /></div>
          </div>
          <div className="bx-row"><span>{t("Paid out", "已付出")}</span><b><NumFlow value={money(T.volume)} /><small>USD₮0</small></b></div>
          <div className="bx-row"><span>{t("Earned by designers", "设计者收益")}</span><b><NumFlow value={Number(T.designers).toFixed(4)} /><small>USD₮0</small></b></div>
          <div className="bx-row"><span>{t("Wallets", "钱包")}</span><b><NumFlow value={T.wallets} />{T.outside ? <small>{t(`${T.outside} outside the team`, `团队外 ${T.outside} 个`)}</small> : null}</b></div>
        </div>
      </section>

      <form className="xp-search" onSubmit={search} data-a role="search">
        <input value={q} onChange={(e) => { setQ(e.target.value); setMiss(false); }} placeholder={t("Search a wallet, agent or payee address, a transaction hash, or circuit #21", "搜索钱包、智能体或收款方地址、交易哈希，或电路 #21") as string} aria-label={t("Search the explorer", "搜索浏览器") as string} spellCheck={false} />
        <button className="btn lime" type="submit"><span>{t("Find", "查找")}</span><span className="k">→</span></button>
        {miss && <p className="m red xp-miss">{t("Nothing in Fusebox matches that. Wallets, agents, payees, transaction hashes and circuit numbers work.", "Fusebox 里没有匹配的结果。可以搜索钱包、智能体、收款方、交易哈希和电路编号。")}</p>}
      </form>

      <div className="blockhead" data-a>
        <h2 className="disp">{t("Every decision", "每一次决策")}</h2>
        <div className="xp-filters" role="group" aria-label={t("Filter decisions", "筛选决策") as string}>
          {(["all", "paid", "stopped"] as const).map((k) => (
            <button key={k} className={filter === k ? "on" : ""} onClick={() => { setFilter(k); setN(PAGE); }} aria-pressed={filter === k}>
              {k === "all" ? t("All", "全部") : k === "paid" ? t("Paid", "放行") : t("Stopped", "拦截")} <small>{k === "all" ? T.decisions : k === "paid" ? T.paid : T.stopped}</small>
            </button>
          ))}
          <select value={by ?? ""} onChange={(e) => { setBy(e.target.value ? Number(e.target.value) : null); setN(PAGE); }} aria-label={t("Stopped by which fuse", "被哪个保险丝拦截") as string}>
            <option value="">{t("Stopped by any fuse", "被任意保险丝拦截")}</option>
            {data.circuits.filter((c) => c.stopped > 0).map((c) => <option key={c.fuseId} value={c.fuseId}>{t(`${c.name}, ${c.stopped} stopped`, `${c.name}，拦截 ${c.stopped}`)}</option>)}
          </select>
        </div>
      </div>
      {who && <p className="xp-who">{t(<>Showing decisions involving <b className="lime">{short(who)}</b>.</>, <>仅显示涉及 <b className="lime">{short(who)}</b> 的决策。</>)} <button className="lime" onClick={() => setWho(null)}>{t("Show all", "显示全部")}</button></p>}

      <div className="bx-feed" data-a>
        <div className="bx-th" aria-hidden="true">
          <span>{t("When", "时间")}</span><span>{t("Result", "结果")}</span><span>{t("Amount", "金额")}</span><span>{t("From wallet to payee", "从钱包到收款方")}</span><span>{t("Fuses", "保险丝")}</span><span />
        </div>
        {rows.slice(0, n).map((d, i) => <TxRow key={`${d.tx}-${d.logIndex}`} d={d} names={names} fresh={fresh.has(`${d.tx}-${d.logIndex}`) ? i : -1} />)}
        {!rows.length && <p className="xp-empty">{t("No decisions match.", "没有匹配的决策。")}</p>}
      </div>
      {rows.length > n && <button className="btn bx-more" onClick={() => setN((x) => x + PAGE)}>{t(`Show ${Math.min(PAGE, rows.length - n)} more`, `再显示 ${Math.min(PAGE, rows.length - n)} 条`)}</button>}

      <div className="blockhead" data-a><h2 className="disp">{t("Circuits", "电路")}</h2><p className="bx-sub">{t("Every fuse is a TapeOut circuit on X Layer.", "每个保险丝都是 X Layer 上的一个 TapeOut 电路。")}</p></div>
      <div className="tbl-w" data-a tabIndex={0} role="region" aria-label={t("Circuits", "电路") as string}>
        <table className="tbl xp-circ">
          <thead><tr><th>{t("Fuse", "保险丝")}</th><th>{t("Circuit", "电路")}</th><th style={{ textAlign: "right" }}>{t("Gates", "门数")}</th><th style={{ textAlign: "right" }}>{t("Decisions", "决策")}</th><th style={{ textAlign: "right" }}>{t("Stopped", "拦截")}</th><th style={{ textAlign: "right" }}>{t("Earned", "收益")}</th><th>{t("Proof", "证明")}</th><th /></tr></thead>
          <tbody>{data.circuits.map((c) => {
            const cert = C[String(c.fuseId)];
            const proved = !!cert?.proved && cert.keccak256.toLowerCase() === c.netlistHash.toLowerCase();
            return (
              <tr key={c.fuseId}>
                <td><Link className="lime" href={`/app/fuse/${c.fuseId}`}>{c.name}</Link> <small className="mute">{t(`Fuse ${c.fuseId}`, `保险丝 ${c.fuseId}`)}</small>{c.original ? null : <small className="bx-alt">{t("Alternative design", "替代设计")}</small>}</td>
                <td className="m">#{c.circuitId}</td>
                <td className="num">{c.gates}{c.nState ? <small className="mute" title={t("Bits of memory the wallet keeps for this circuit between payments (e.g. a blown Breaker)", "钱包在两次付款之间为这个电路保存的记忆位（比如已熔断的 Breaker）")}> {t(`+ ${c.nState} memory bit${c.nState > 1 ? "s" : ""}`, `+ ${c.nState} 个记忆位`)}</small> : null}</td>
                <td className="num">{c.decisions}</td>
                <td className={`num${c.stopped ? " red" : ""}`}>{c.stopped}<span className="bx-cbar" aria-hidden="true"><i style={{ transform: `scaleX(${c.decisions ? c.stopped / c.decisions : 0})` }} /></span></td>
                <td className="num">{Number(c.lifetimeEarned).toFixed(4)}</td>
                <td className={`m ${proved ? "lime" : "mute"}`}>{proved ? t("Proved on every input", "已在全部输入上证明") : t("Not proved yet", "尚未证明")}</td>
                <td><Link className="lime" href={`/app/fuse/${c.fuseId}#run`}>{t("Run it →", "运行 →")}</Link></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>

      <div className="blockhead" data-a><h2 className="disp">{t("Wallets", "钱包")}</h2><p className="bx-sub">{t("Made by Fusebox's factories, newest first. Team wallets are our own demo and test wallets.", "由 Fusebox 工厂创建，最新的在前。团队钱包是我们自己的演示与测试钱包。")}</p></div>
      <div className="xp-wallets" data-a>
        {data.wallets.map((w) => (
          <Link key={w.address} href={`/app/w/${w.address}`} className="xp-w m">
            <span>{short(w.address)} <small className="mute">{w.version}</small>{w.team ? <small className="xp-team">{t("team", "团队")}</small> : <small className="xp-out">{t("outside", "外部")}</small>}</span>
            <span className="mute">{t(`${w.decisions} decisions`, `${w.decisions} 次决策`)}{w.stopped ? <>{t(", ", "，")}<span className="red">{t(`${w.stopped} stopped`, `拦截 ${w.stopped} 笔`)}</span></> : null}</span>
          </Link>
        ))}
      </div>
      <p className="proof m" data-a>{t(<>Read from the Decision events Fusebox wallets emit on X Layer. Every row links to its transaction, so you can check it on <a className="lime" href={OKLINK} target="_blank" rel="noreferrer">OKLink ↗</a> too. Fees paid by all checks so far: {fmt(T.fees, 4)} USD₮0, {100 - T.protocolBps / 100}% to designers.</>, <>读取自 Fusebox 钱包在 X Layer 上发出的 Decision 事件。每一行都链接到它的交易，你也可以在 <a className="lime" href={OKLINK} target="_blank" rel="noreferrer">OKLink ↗</a> 上核对。目前所有检查支付的费用：{fmt(T.fees, 4)} USD₮0，其中 {100 - T.protocolBps / 100}% 归设计者。</>)}</p>
    </div>
  );
}
