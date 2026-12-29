"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import type { Atlas } from "@/lib/atlas";
import { amt, short, useAtlas } from "@/lib/hooks";
import { TEMPLATES } from "@/lib/templates";
import { useLang } from "@/lib/i18n";
import { gsap, useGSAP, reduced } from "@/lib/gsap";
import { Glyph, Plate, type GlyphName } from "./Pixel";
import "@/app/app/states.css";
import HoldButton from "@/components/kit/HoldButton";

/* Previews for the empty states: what a page looks like once you're in. Each is labelled as an example; the fleet and
   the approval read real team wallets on mainnet, the first-payment strip is an illustration of the flow. */

const FZ = ["Daily Cap", "Payee Guard", "Breaker", "Repeat Guard"];

/** Entrance for an empty state: the numbered steps slide in one by one, their numbers count up, then the ways in rise.
 *  Rendered (hidden) as the first child of a .st-split, it animates its parent; reduced motion leaves everything still. */
export function StMotion() {
  const r = useRef<HTMLSpanElement>(null);
  useGSAP(() => {
    const el = r.current?.parentElement;
    if (!el || reduced()) return;
    const tl = gsap.timeline({ delay: 0.3 });
    tl.from(el.querySelectorAll(".st-steps li"), { x: -24, autoAlpha: 0, duration: 0.8, stagger: 0.09 })
      .from(el.querySelectorAll(".st-steps .ix"), { yPercent: 60, autoAlpha: 0, duration: 0.6, stagger: 0.09 }, "<0.1")
      .from(el.querySelectorAll(".st-opt"), { y: 22, autoAlpha: 0, duration: 0.8, stagger: 0.1 }, "-=0.5")
      .from(el.querySelectorAll(".st-side > *"), { y: 26, autoAlpha: 0, duration: 0.9 }, 0.15);
  }, []);
  return <span ref={r} hidden />;
}

/** A small horizontal line of four fuses: lit lime when they hold, red where they blow. */
function MiniWire({ state }: { state: "idle" | "pass" | "stop" }) {
  const W = 520, C = 34, x0 = 64, gap = 98;
  const col = (k: number) => (state === "idle" ? "#3a3a38" : state === "pass" ? "#bbfe2f" : k === 1 || k === 2 ? "#ff5232" : "#bbfe2f");
  const reach = state === "pass" ? W - 64 : state === "stop" ? x0 + gap + 20 : 0;
  return (
    <svg viewBox={`0 0 ${W} 86`} role="img" aria-label="">
      <line x1="34" y1={C} x2={W - 34} y2={C} stroke="#2e2e2c" strokeWidth="2" strokeDasharray="5 4" />
      {reach > 0 && <line x1="34" y1={C} x2={reach} y2={C} stroke="#bbfe2f" strokeWidth="2" style={{ transition: "all .5s" }} />}
      <rect x="10" y={C - 10} width="24" height="20" fill="#0b0b0b" stroke="rgba(255,255,255,.3)" />
      <rect x={W - 34} y={C - 10} width="24" height="20" fill="#0b0b0b" stroke={state === "pass" ? "#bbfe2f" : "rgba(255,255,255,.3)"} />
      {FZ.map((n, k) => {
        const x = x0 + k * gap;
        return (
          <g key={n}>
            <rect x={x} y={C - 12} width="10" height="24" fill="#d9d9d4" /><rect x={x + 62} y={C - 12} width="10" height="24" fill="#d9d9d4" />
            <rect x={x + 10} y={C - 9} width="52" height="18" fill="#0b0b0b" stroke="rgba(255,255,255,.3)" />
            <path d={`M${x + 12} ${C}h8l4-6 5 12 5-12 5 12 4-6h${state === "stop" && (k === 1 || k === 2) ? 0 : 11}`} fill="none" stroke={col(k)} strokeWidth="1.6" style={{ transition: "stroke .3s" }} />
            <text x={x + 36} y={C + 34} textAnchor="middle" fill={state === "stop" && (k === 1 || k === 2) ? "#ff5232" : "#8d8d89"} fontFamily="var(--mono)" fontSize="9.5" letterSpacing=".6">{n.toUpperCase()}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** First payment, as an illustration: get ready, pay a saved payee, then the same payment to a stranger is stopped. */
export function FirstPreview() {
  const { t } = useLang();
  const [n, setN] = useState(0); // rows lit
  useEffect(() => {
    if (reduced()) { setN(5); return; }
    const id = setTimeout(() => setN((x) => (x >= 7 ? 0 : x + 1)), n >= 5 ? 1600 : 950);
    return () => clearTimeout(id);
  }, [n]);
  const rows: { g: GlyphName; b: string; s: string; tag: string; no?: boolean }[] = [
    { g: "coin", b: t("Money in the wallet", "钱包里的资金"), s: t("USD₮0 on X Layer", "X Layer 上的 USD₮0"), tag: t("Ready", "就绪") },
    { g: "status", b: t("Gas for your agent", "智能体的 gas"), s: t("a little OKB, or gasless", "一点 OKB，或免 gas"), tag: t("Ready", "就绪") },
    { g: "approve", b: t("A saved payee", "一个已保存的收款方"), s: "Kano Cotton", tag: t("Saved", "已保存") },
    { g: "send", b: t("Your agent pays them", "智能体向它付款"), s: t("every fuse holds, in one transaction", "每个保险丝都放行，一笔交易完成"), tag: t("Paid", "已付款") },
    { g: "stop", b: t("The same payment to a stranger", "同样的付款发给陌生地址"), s: t("a read-only check: nothing trips", "只读检查：不会触发任何保险丝"), tag: t("Stopped", "已拦截"), no: true },
  ];
  const wire = n >= 5 ? "stop" : n >= 4 ? "pass" : "idle";
  return (
    <div className="st-ex">
      <div className="st-ex-h m"><span>{t("a first payment, step by step", "第一笔付款，一步一步")}</span><span className="mute">{Math.min(n, 5)} / 5</span></div>
      <div className="st-strip">
        {rows.map((r, k) => (
          <div key={r.b} className={`st-strip-row${k < n ? (r.no ? " no" : " on") : ""}`}>
            <span className="gl"><Glyph name={r.g} size={16} color={k < n ? (r.no ? "var(--red)" : "var(--lime)") : "var(--dim)"} /></span>
            <span><b>{r.b}</b><small>{r.s}</small></span>
            <span className="st-tag">{k < n ? r.tag : "—"}</span>
          </div>
        ))}
      </div>
      <div className="st-wire"><MiniWire state={wire} /></div>
      <div className="st-ex-f">{t("An illustration of the flow. On your own wallet it's real: the payment and the check run on X Layer mainnet.", "这是流程示意。在你自己的钱包上一切都是真实的：付款和检查都在 X Layer 主网上运行。")}</div>
    </div>
  );
}

/** My wallets, before connecting: real team wallets on mainnet, read now, as the fleet view would list them. */
const FLEET = ["invoice", "payroll", "desk", "circle"].map((id) => TEMPLATES.find((x) => x.id === id)!).filter(Boolean);
export function FleetPreview() {
  const { t, zh } = useLang();
  const [rows, setRows] = useState<(Atlas | null)[] | null>(null);
  useEffect(() => {
    let on = true;
    Promise.all(FLEET.map((x) => fetch(`/api/wallet/${x.live}`).then((r) => (r.ok ? r.json() : null)).catch(() => null))).then((r) => on && setRows(r));
    return () => { on = false; };
  }, []);
  return (
    <div className="st-ex">
      <div className="st-ex-h m"><span>{t("the team's wallets on mainnet", "团队在主网上的钱包")}</span><span className="mute">{t("read from X Layer", "读取自 X Layer")}</span></div>
      <div className="st-fleet">
        {!rows ? FLEET.map((x) => <div key={x.id} className="st-sk" />) : FLEET.map((x, k) => {
          const a = rows[k];
          if (!a) return null;
          const blown = a.fuses.filter((f) => f.latched).length;
          const bad = a.paused || blown > 0;
          return (
            <Link key={x.id} className="st-fl" href={`/app/w/${x.live}`} data-cursor={t("Open", "打开")}>
              <span className="st-fl-id"><span className={`st-dot${bad ? " red" : ""}`} aria-hidden="true" /><Plate address={x.live as Address} size={22} /><span style={{ minWidth: 0 }}><b>{zh ? x.nameZh : x.name}</b><small>{short(x.live)} · {t(`${a.fuses.length} fuses`, `${a.fuses.length} 个保险丝`)}</small></span></span>
              <span className="st-fl-c"><span>{t("Balance", "余额")}</span><b>{amt(a.balance)}</b></span>
              <span className="st-fl-c"><span>{t("Paid · stopped", "放行 · 拦截")}</span><b><span className="lime">{a.counts.allowed}</span> · <span style={{ color: a.counts.blocked ? "var(--red)" : undefined }}>{a.counts.blocked}</span></b></span>
              <span className="st-fl-c"><span>{t("Status", "状态")}</span><b className={bad ? "red" : "lime"}>{a.paused ? t("Paused", "已暂停") : blown ? t(`${blown} blown`, `${blown} 个熔断`) : t("Live", "运行中")}</b></span>
            </Link>
          );
        })}
      </div>
      <div className="st-ex-f">{t(<>Team test wallets, one per everyday template, read live. Yours appear here the moment you connect the wallet that owns them. <Link href="/app/explorer">Every wallet in the explorer →</Link></>, <>团队的测试钱包，每个日常模板一个，实时读取。连接拥有你钱包的地址后，你的钱包会立刻出现在这里。<Link href="/app/explorer">在浏览器中查看所有钱包 →</Link></>)}</div>
    </div>
  );
}

/** Approvals, before connecting: a real payment Atlas's agent was stopped on, waiting for two of its three approvers. */
export function ApprovalPreview() {
  const { t } = useLang();
  const [demo, setDemo] = useState(false);
  const { data } = useAtlas(30000);
  const two = data?.fuses.findIndex((f) => f.key === "approval-2of3") ?? -1;
  const d = two >= 0 ? data!.decisions.find((x) => !x.allowed && x.status[two] === "blew") : undefined;
  const thr = two >= 0 ? data!.fuses[two].a : null;
  return (
    <div className="st-ex">
      <div className="st-ex-h m"><span>{t("a payment waiting on approvers", "等待审批人的付款")}</span><span className="mute">{t("Atlas · mainnet", "Atlas · 主网")}</span></div>
      {!data ? <div className="st-appr"><div className="st-sk" /><div className="st-sk" /></div> : !d ? (
        <div className="st-appr"><p className="st-appr-memo">{t("Nothing on Atlas is waiting for approvers right now.", "Atlas 上目前没有等待审批的付款。")}</p></div>
      ) : (
        <div className="st-appr">
          <div className="st-appr-top"><b>{amt(d.amount)}<small>USD₮0</small></b><span className="st-appr-to">#{d.id} · {t("to", "付给")} {short(d.to)}</span></div>
          {d.memo && <p className="st-appr-memo">&ldquo;{d.memo}&rdquo;</p>}
          <div className="st-appr-why"><Glyph name="stop" size={14} color="var(--red)" /><span>{t(<>Two of Three said no: it&apos;s over the {thr} USD₮0 threshold, so two of three approvers must sign this exact payment before the agent&apos;s retry can pass.</>, <>Two of Three 拒绝了它：金额超过 {thr} USD₮0 的阈值，必须由三位审批人中的两位为这笔付款签名，智能体重试时才能通过。</>)}</span></div>
          <div className="st-seats">{(data.approvers.length ? data.approvers : [null, null, null]).slice(0, 3).map((s, i) => <div key={i}><span>{t(`Seat ${i + 1}`, `席位 ${i + 1}`)}</span><b>{s ? short(s) : "—"}</b><span>{t("waiting", "等待中")}</span></div>)}</div>
          {/* try the gesture here: nothing is signed, the card only turns over to show what a real approval looks like */}
          {!demo ? <div className="st-appr-act ow-demo"><HoldButton label={t("Hold to approve, as a try", "按住试试批准")} doneLabel={t("Approved", "已批准")} hint={t("A sample: nothing is signed", "示例：不会签名")} onHold={() => window.setTimeout(() => setDemo(true), 650)} /></div>
            : <div className="ow-demo-done" role="status"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="var(--lime)" strokeWidth="2.4" aria-hidden="true"><path d="m4 11.5 4.6 4.2L18 6" /></svg><div><b>{t("That is how it feels.", "就是这种感觉。")}</b><p>{t("Nothing was signed. Connect the wallet that holds a seat and the same hold signs this exact payment.", "什么都没有签名。连接持有席位的钱包后，同样按住就会为这笔付款签名。")}</p><button type="button" className="linkbtn m" onClick={() => setDemo(false)}>{t("Again", "再来一次")}</button></div></div>}
        </div>
      )}
      <div className="st-ex-f">{t("A real payment Atlas's agent was stopped on, read from X Layer. Approvers sign one exact payee and amount; nothing else gets through.", "Atlas 的智能体被拦截的一笔真实付款，读取自 X Layer。审批人只为确切的收款方和金额签名；其他任何付款都过不去。")}</div>
    </div>
  );
}
