"use client";
import { useEffect, useRef, useState } from "react";
import type { Explorer, ExCircuit, ExDecision, ExFuse } from "@/lib/explorer";
import { SOCKETS } from "@/lib/sockets";
import { outBit, unpack, type Pin } from "@/lib/bits";
import { useLang } from "@/lib/i18n";
import Btn, { Roll } from "./Btn";
import { Live } from "./Hero";
import { armed, explorer, reducedMotion } from "./data";
import Toasts, { type ToastItem } from "@/components/kit/Toasts";

const ROWS = 6;
const POOL = 12;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const money = (v: string) => { const n = Number(v); return n === 0 ? "0" : String(Number(n.toFixed(n < 0.01 ? 4 : 2))); };
function ago(ts: number, zh: boolean) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 5400) { const m = Math.max(1, Math.round(s / 60)); return zh ? `${m} 分钟前` : `${m} min ago`; }
  if (s < 129600) { const h = Math.round(s / 3600); return zh ? `${h} 小时前` : `${h} h ago`; }
  const d = Math.round(s / 86400); return zh ? `${d} 天前` : `${d} days ago`;
}
type Stop = { d: ExDecision; f: ExFuse; c: ExCircuit };
type Run = { state: "idle" | "run" | "err" } | { state: "done"; out: string; same: boolean };

/** The latest stopped payment whose "no" came from a fuse without memory: it replays exactly from the recorded bits. */
function latestStop(x: Explorer): Stop | null {
  const byId = new Map(x.circuits.map((c) => [c.fuseId, c]));
  for (const d of x.decisions) {
    if (d.allowed) continue;
    for (const f of d.fuses) {
      const c = byId.get(f.fuseId);
      if (f.status === "blew" && c && c.nState === 0 && f.output !== "0x") return { d, f, c };
    }
  }
  return null;
}

/**
 * The explorer on the landing page: the latest real decisions arriving as toasts that stack and expand (after @pitus_
 * on Kites Motion), and the latest stop re-run on TapeOut's processor in the browser.
 */
export default function Record() {
  const { t, zh } = useLang();
  const root = useRef<HTMLElement>(null);
  const [data, setData] = useState<Explorer | null>(null);
  const [run, setRun] = useState<Run>({ state: "idle" });
  const stop = data ? latestStop(data) : null;
  useEffect(() => { explorer().then(setData); }, []);
  const names = new Map((data?.circuits ?? []).map((c) => [c.fuseId, c.name]));

  /** one decision as a toast: "checking" first, then what X Layer answered */
  const toast = (d: ExDecision, id: string, checking = false): ToastItem => {
    const amt = `${money(d.amount)} USD₮0`;
    if (checking) return { id, icon: "comet", tone: "ink", title: t(`Checking ${amt} against ${d.fuses.length} fuses`, `正在用 ${d.fuses.length} 个保险丝检查 ${amt}`), sub: t("X Layer mainnet", "X Layer 主网") };
    const blew = d.fuses.filter((f) => f.status !== "pass").map((f) => names.get(f.fuseId) ?? `#${f.fuseId}`);
    const when = ago(d.time, zh);
    return d.allowed
      ? { id, icon: "wave", tone: "lime", title: <><span className="v">{t("Paid", "放行")}</span> {amt} {t("to", "给")} {short(d.to)}</>, sub: t(`All ${d.fuses.length} fuses held, ${when}`, `${d.fuses.length} 个保险丝全部通过，${when}`), action: { label: t("Open", "打开"), href: `/app/explorer/tx/${d.tx}` } }
      : { id, icon: "checker", tone: "red", title: <><span className="v">{t("Stopped", "拦截")}</span> {amt}</>, sub: t(`${blew.join(" and ")} blew, ${when}`, `${blew.join("、")} 熔断，${when}`), action: { label: t("Open", "打开"), href: `/app/explorer/tx/${d.tx}` } };
  };
  // Until the visitor moves, the last six sit open as a plain list. Then the stack folds, and the latest decisions
  // arrive one by one, oldest first, each checking and then answering, while the stage is on screen.
  const [feed, setFeed] = useState<{ d: ExDecision; id: string; checking: boolean }[] | null>(null);
  const [still, setStill] = useState(true);
  const [touch, setTouch] = useState(false);
  // the stack shows itself folded for a few arrivals, then opens into the full list so the stage never sits half empty
  const [auto, setAuto] = useState(false);
  useEffect(() => { setTouch(window.matchMedia("(hover: none)").matches); }, []);
  useEffect(() => {
    if (!data) return;
    const pool = data.decisions.slice(0, POOL).reverse();
    let i = 0, n = 0, timer = 0, unfold = 0, seen = false, live = true, playing = false;
    const step = () => {
      if (!live) return;
      if (!seen || document.hidden) { playing = false; return; }
      const d = pool[i % pool.length]; i++;
      const id = `${d.tx}-${d.logIndex}-${n++}`;
      setFeed((f) => [{ d, id, checking: true }, ...(f ?? [])].slice(0, ROWS + 1));
      window.setTimeout(() => live && setFeed((f) => f && f.map((x) => (x.id === id ? { ...x, checking: false } : x))), 950);
      timer = window.setTimeout(step, 2600);
    };
    const play = () => { if (!playing && seen && !document.hidden) { playing = true; step(); } };
    let io: IntersectionObserver | undefined;
    const vis = () => play();
    armed().then(() => {
      if (!live || reducedMotion()) return;
      const stage = root.current?.querySelector(".h-feed"); if (!stage) return;
      // start from the five before the newest, so the newest arrives within a few seconds
      i = Math.max(0, pool.length - 6);
      setStill(false);
      setFeed(pool.slice(0, i).reverse().slice(0, ROWS).map((d, k) => ({ d, id: `${d.tx}-${d.logIndex}-p${k}`, checking: false })));
      io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) { play(); if (!unfold) unfold = window.setTimeout(() => live && setAuto(true), 5600); } }, { threshold: 0.2 });
      io.observe(stage);
      document.addEventListener("visibilitychange", vis);
    });
    return () => { live = false; window.clearTimeout(timer); window.clearTimeout(unfold); io?.disconnect(); document.removeEventListener("visibilitychange", vis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const items: ToastItem[] = data
    ? (feed ?? data.decisions.slice(0, ROWS).map((d) => ({ d, id: `${d.tx}-${d.logIndex}`, checking: false }))).map((x) => toast(x.d, x.id, x.checking))
    : [];

  async function replay(s: Stop) {
    setRun({ state: "run" });
    try {
      const { runOnChain } = await import("@/components/app/RunCircuit");
      const r = await runOnChain(s.c.processor, s.c.circuitId, s.f.input, 0);
      setRun({ state: "done", out: r.out, same: outBit(r.out) === outBit(s.f.output) });
    } catch { setRun({ state: "err" }); }
  }
  useEffect(() => {
    if (!stop || run.state !== "idle") return;
    const card = root.current?.querySelector(".h-replay"); if (!card) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); replay(stop); } }, { threshold: 0.3 });
    io.observe(card);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop?.d.tx]);

  const T = data?.totals;
  const pins = stop ? ((SOCKETS[stop.c.socket]?.pins ?? []) as readonly Pin[]) : [];
  const fields = stop && pins.reduce((s, p) => s + p[1], 0) === stop.c.nIn ? unpack(stop.f.input, pins) : [];

  return (
    <section className="h-sec h-record" id="record" ref={root} aria-labelledby="record-h">
      <div className="h-wrap h-split">
        <h2 className="h-display h-h2" id="record-h">{t(<>Don&apos;t trust us. <Live>Replay it.</Live></>, <>别信我们，<Live>自己重跑。</Live></>)}</h2>
        <p className="h-lead">{t(
          "Every decision a Fusebox wallet makes is written on X Layer with the exact bits each circuit was given and the bit it answered. Open any of them, or re-run it on TapeOut's processor from your browser.",
          "Fusebox 钱包的每一次决策都写在 X Layer 上，连同每个电路收到的确切比特和它回答的比特。打开任意一条，或者在你的浏览器里用 TapeOut 的处理器重跑。",
        )}</p>
      </div>
      <div className="h-wrap h-rec-body">
        <div className="h-feed">
          <p className="h-feed-cap"><span className="h-feed-l"><span className="h-dot" aria-hidden="true" />{t("Latest decisions on X Layer mainnet", "X Layer 主网上的最新决策")}</span>{T && <span>{t(`${T.paid} paid and `, `放行 ${T.paid}，`)}<b className="red">{t(`${T.stopped} stopped`, `拦截 ${T.stopped}`)}</b>{t(` of ${T.decisions}`, `，共 ${T.decisions}`)}</span>}</p>
          <div className={`h-stage${still ? " still" : ""}`}>
            <Toasts items={items} max={ROWS} open={still || touch || auto ? true : undefined} label={t("Latest decisions on X Layer mainnet", "X Layer 主网上的最新决策")} />
            {!still && !touch && !auto && <p className="h-stage-hint" aria-hidden="true">{t("Hover the stack to open the last six", "把指针移到堆叠上，展开最近六条")}</p>}
          </div>
        </div>
        <div className="h-replay">
          {stop ? (
            <>
              <p className="h-replay-k">{t("Re-running the latest stop", "重跑最近一次拦截")}</p>
              <h3>{t(<>{stop.c.name} <span className="red">said no</span>.</>, <>{stop.c.name} <span className="red">说了“否”</span>。</>)}</h3>
              <p className="h-small">{t(`${money(stop.d.amount)} USD₮0, ${ago(stop.d.time, false)}, circuit #${stop.c.circuitId}`, `${money(stop.d.amount)} USD₮0，${ago(stop.d.time, true)}，电路 #${stop.c.circuitId}`)}</p>
              {fields.length > 0 && <dl className="h-pins">{fields.map((p) => <div key={p.name}><dt>{p.name}</dt><dd>{p.value}</dd></div>)}</dl>}
              <div className="h-term">
                <p><span>$</span> eval({stop.c.circuitId}, {stop.f.input})</p>
                <p><span>{t("recorded on X Layer", "X Layer 上的记录")}</span> <b className="red">{stop.f.output}</b></p>
                <p className={`h-term-live ${run.state === "done" ? (run.same ? "ok" : "no") : ""}`} aria-live="polite">
                  {run.state === "idle" && <span>{t("waiting…", "等待中…")}</span>}
                  {run.state === "run" && <span>{t("asking TapeOut's processor…", "正在询问 TapeOut 的处理器…")}<i className="h-caret" /></span>}
                  {run.state === "err" && <span className="red">{t("X Layer didn't answer. Try again.", "X Layer 没有回应，请再试一次。")}</span>}
                  {run.state === "done" && (run.same ? <span>{t(<>re-run just now <b>{run.out}</b>, the same answer</>, <>刚刚重跑 <b>{run.out}</b>，回答一致</>)}</span> : <span className="red">{t(`re-run just now ${run.out}, a different answer`, `刚刚重跑 ${run.out}，回答不一致`)}</span>)}
                </p>
              </div>
              <div className="h-ctas">
                <button type="button" className="h-btn line" onClick={() => replay(stop)} disabled={run.state === "run"}><svg className="h-run" aria-hidden="true"><rect x=".5" y=".5" pathLength={100} /></svg><Roll text={run.state === "run" ? t("Running…", "运行中…") : t("Run it again", "再跑一次")} /><span className="sr">{t("Run it again", "再跑一次")}</span></button>
                <Btn href={`/app/explorer/tx/${stop.d.tx}`} kind="text" label={t("Open this decision", "打开这次决策")} />
              </div>
            </>
          ) : <p className="h-small">{data ? t("No stops yet.", "暂无拦截。") : t("Reading X Layer…", "正在读取 X Layer…")}</p>}
        </div>
      </div>
      <div className="h-wrap h-row-end">
        <Btn href="/app/explorer" kind="line" label={t("Open the explorer", "打开浏览器")} />
      </div>
    </section>
  );
}
