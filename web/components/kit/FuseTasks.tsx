"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { gsap, reduced } from "@/lib/gsap";
import PixelThink from "./PixelThink";

/**
 * A task list that ticks itself off (after @arknow91 on Kites Motion), as the fuses of one payment. The card grows a
 * row at a time; each row slides up 14 px into a clipped edge while the card's height springs open; while a fuse works,
 * a band of light runs through its grey text and a 3 by 3 dot sign (corners off) pulses; then the dots fade, a disc
 * grows with a small overshoot and the tick draws itself (lime: the fuse held), or a red disc with a cross and the
 * reason (the fuse blew). The counter rolls; at the end it turns into a "Paid" or "Stopped" pill.
 */
export type TaskState = "wait" | "run" | "pass" | "blew";
export interface Task { name: string; state: TaskState; work: string; note?: string }

/** Plays a real result row by row: each fuse arrives, works for `run` ms, then shows its real status. State from an
 *  earlier run is never shown for the new one, not even for a frame. */
export function useTaskRun(statuses: ("pass" | "blew")[] | null | undefined, runId: number | null | undefined, { gap = 640, run = 520, lead = 0 } = {}) {
  const [st, setSt] = useState<{ id: number | null; shown: number; states: TaskState[]; finished: boolean }>({ id: null, shown: 0, states: [], finished: false });
  useEffect(() => {
    if (!statuses || runId == null) return;
    const n = statuses.length, id = runId;
    if (reduced()) { setSt({ id, shown: n, states: [...statuses], finished: true }); return; }
    setSt({ id, shown: 0, states: statuses.map(() => "wait"), finished: false });
    const ids: number[] = [];
    const L = Math.max(0, lead);
    const up = (f: (p: typeof st) => Partial<typeof st>) => setSt((p) => (p.id === id ? { ...p, ...f(p) } : p));
    statuses.forEach((s, i) => {
      ids.push(window.setTimeout(() => up((p) => ({ shown: i + 1, states: p.states.map((x, j) => (j === i ? "run" : x)) })), L + i * gap));
      ids.push(window.setTimeout(() => up((p) => ({ states: p.states.map((x, j) => (j === i ? s : x)) })), L + i * gap + run));
    });
    ids.push(window.setTimeout(() => up(() => ({ finished: true })), L + (n - 1) * gap + run + 260));
    return () => ids.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);
  const mine = runId != null && st.id === runId;
  // `lead`: still thinking (the result is in, the first row hasn't arrived yet)
  return { shown: mine ? st.shown : 0, states: mine ? st.states : [], finished: mine && st.finished, lead: mine && st.shown === 0 && !st.finished };
}

// a 3 by 3 sign with its corners off
const DOTS = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]];

function Sign({ state }: { state: TaskState }) {
  return (
    <span className={`tk-sign ${state}`} aria-hidden="true">
      <span className="tk-dots">{DOTS.map(([x, y], i) => <i key={i} style={{ gridColumn: x + 1, gridRow: y + 1, animationDelay: `${(x + y) * 150}ms` }} />)}</span>
      <span className="tk-disc">
        <svg viewBox="0 0 20 20">{state === "blew" ? <path d="M6.5 6.5 13.5 13.5M13.5 6.5 6.5 13.5" pathLength={1} /> : <path d="M5.6 10.4 8.6 13.2 14.4 7" pathLength={1} />}</svg>
      </span>
    </span>
  );
}

function Row({ t, live }: { t: Task; live: boolean }) {
  const ref = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !live || reduced()) return;
    // the slot springs open while the row rises into it from under the clipped edge
    const h = el.offsetHeight;
    const tl = gsap.timeline();
    tl.fromTo(el, { height: 0 }, { height: h, duration: 0.24, ease: "back.out(1.6)", clearProps: "height" })
      .fromTo(el.firstElementChild, { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.3, ease: "power2.out", clearProps: "transform,opacity,visibility" }, 0.06);
    return () => { tl.kill(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <li ref={ref} className={`tk-row ${t.state}`}>
      <div className="tk-in">
        <Sign state={t.state} />
        <div className="tk-txt">
          <b>{t.name}</b>
          <span className={`tk-work${t.state === "run" ? " shine" : ""}`} data-text={t.work}>{t.state === "pass" || t.state === "blew" ? t.note ?? t.work : t.work}</span>
        </div>
      </div>
    </li>
  );
}

export default function FuseTasks({ title, tasks, shown, verdict, meta, thinking, thinkLabel, idle, paidLabel, stoppedLabel, foot }: {
  title: ReactNode; tasks: Task[]; shown: number; verdict: "paid" | "stopped" | null; meta?: ReactNode;
  thinking?: boolean; thinkLabel?: string; idle?: ReactNode; paidLabel: string; stoppedLabel: string; foot?: ReactNode;
}) {
  const done = tasks.slice(0, shown).filter((t) => t.state === "pass" || t.state === "blew").length;
  const resting = shown === 0 && !thinking;
  const rows = resting ? tasks.map((t) => ({ ...t, state: "wait" as TaskState })) : tasks.slice(0, shown);
  return (
    <div className={`tk${verdict ? ` end ${verdict}` : ""}${thinking ? " thinking" : ""}`} aria-busy={thinking || (shown > 0 && !verdict)}>
      <div className="tk-h">
        <span className="tk-arrow" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" /></svg></span>
        <span className="tk-title">{title}</span>
        {meta && <span className="tk-pill">{meta}</span>}
        <span className="tk-count">
          {verdict ? (
            <span key={verdict} className={`tk-end ${verdict}`}>{verdict === "paid" ? paidLabel : stoppedLabel}</span>
          ) : (
            <span className="tk-n" key="n"><span className="tk-roll" style={{ transform: `translateY(-${done * (100 / (tasks.length + 1))}%)` }}>{Array.from({ length: tasks.length + 1 }, (_, i) => <span key={i}>{i}</span>)}</span>/{tasks.length}</span>
          )}
        </span>
      </div>
      {thinking && !shown ? (
        <div className="tk-think"><PixelThink label={thinkLabel} /></div>
      ) : (
        <ul className={`tk-rows${resting ? " resting" : ""}`}>
          {rows.map((t, i) => <Row key={`${resting ? "r" : "l"}${i}`} t={t} live={!resting} />)}
        </ul>
      )}
      {resting && idle && <div className="tk-idle">{idle}</div>}
      {foot}
    </div>
  );
}

/** What each shipped fuse is doing while it works, and what it guards while it waits, in both languages. A designer's
 *  fuse gets the plain line. Looked up by key, or by the shipped name when only the name is known. */
const WORK: Record<string, [string, string, string, string]> = {
  "daily-cap": ["Adding it to what went out today", "把它计入今天已付出的金额", "No more than the cap in a UTC day", "每个 UTC 日不超过上限"],
  "payee-guard": ["Looking for the payee in the saved list", "在已保存的收款方里查找", "Saved payees only; a new one gets a small trial amount", "只付已保存的收款方；新收款方只能试付小额"],
  breaker: ["Checking for a payment to a stranger", "检查是否付给陌生地址", "Trips on a stranger and stays blown until reset", "遇到陌生地址就熔断，直到被重置"],
  "approval-2of3": ["Checking whether it needs two approvers", "检查是否需要两位审批人", "Above a threshold, two of three approvers sign", "超过阈值需三位审批人中的两位签名"],
  "repeat-guard": ["Checking whether this invoice already went out", "检查这张发票是否已经付过", "The same invoice gets paid once", "同一张发票只付一次"],
};
const BY_NAME: Record<string, string> = { "Daily Cap": "daily-cap", "Payee Guard": "payee-guard", Breaker: "breaker", "Two of Three": "approval-2of3", "Repeat Guard": "repeat-guard" };
const look = (k?: string) => (k && (WORK[k] ?? WORK[BY_NAME[k]])) || ["Running its circuit on X Layer", "在 X Layer 上运行它的电路", "A TapeOut circuit on X Layer", "X Layer 上的一个 TapeOut 电路"];
export const fuseWork = (key: string | undefined, zh: boolean) => look(key)[zh ? 1 : 0];
export const fuseDesc = (key: string | undefined, zh: boolean) => look(key)[zh ? 3 : 2];
