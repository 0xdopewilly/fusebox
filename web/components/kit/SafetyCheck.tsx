"use client";
import { useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";

/**
 * A safety checklist in front of a serious owner action (after @nickpyl's "Delete wallet with a safety checklist"
 * on Kites Motion). The button opens a panel: a card turns over from grey to the action's colour and shows what is
 * at stake, the statements slide in, and each tick pops. The confirm button stays pale and locked until every box is
 * ticked, then fills solid with one soft pulse. Confirming shakes the card once and runs the action.
 * tone "red" is for stopping money (freeze, pause); "lime" is for letting it move again (reset).
 */
export default function SafetyCheck({ label, title, stake, stakeSub, items, confirm, cancel, tone = "red", disabled, onConfirm, className = "btn danger" }: {
  label: string; title: string; stake: string; stakeSub: string; items: string[]; confirm: string; cancel: string;
  tone?: "red" | "lime"; disabled?: boolean; onConfirm: () => void; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [ticks, setTicks] = useState<boolean[]>(() => items.map(() => false));
  const panel = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const all = ticks.length > 0 && ticks.every(Boolean);

  useEffect(() => { setTicks(items.map(() => false)); }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // opening: the panel grows, the card turns from grey to its colour, the statements follow 50 ms apart
  useEffect(() => {
    const el = panel.current; if (!open || !el) return;
    if (reduced()) { gsap.set(el, { height: "auto", autoAlpha: 1 }); return; }
    const tl = gsap.timeline();
    tl.fromTo(el, { height: 0, autoAlpha: 0 }, { height: "auto", autoAlpha: 1, duration: 0.45, ease: "snap" })
      .fromTo(card.current, { rotateX: -90, transformPerspective: 700, transformOrigin: "50% 0%" }, { rotateX: 0, duration: 0.55, ease: "back.out(1.6)" }, 0.08)
      // the card arrives grey, then takes the action's colour
      .fromTo(card.current, { backgroundColor: "#2a2a29", color: "#9d9d98" }, { backgroundColor: tone === "red" ? "#ff5232" : "#bbfe2f", color: tone === "red" ? "#1a0400" : "#0c1400", duration: 0.35, ease: "power1.inOut", clearProps: "backgroundColor,color" }, 0.42)
      .fromTo(el.querySelectorAll(".sc-item"), { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.4, stagger: 0.05, ease: "snap" }, 0.22)
      .fromTo(el.querySelector(".sc-acts"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3 }, 0.4);
    return () => { tl.kill(); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // every box ticked: the confirm fills and breathes once
  useEffect(() => {
    if (!all || !go.current || reduced()) return;
    gsap.fromTo(go.current, { scale: 1 }, { scale: 1.04, duration: 0.16, yoyo: true, repeat: 1, ease: "power2.out" });
  }, [all]);

  const close = () => {
    const el = panel.current;
    const done = () => { setOpen(false); setTicks(items.map(() => false)); };
    if (!el || reduced()) return done();
    gsap.to(el, { height: 0, autoAlpha: 0, duration: 0.32, ease: "power2.in", onComplete: done });
  };
  const tick = (i: number, e: React.MouseEvent<HTMLButtonElement>) => {
    setTicks((t) => t.map((v, k) => (k === i ? !v : v)));
    const box = e.currentTarget.querySelector(".sc-box");
    if (box && !reduced()) gsap.fromTo(box, { scale: 0.8 }, { scale: 1, duration: 0.35, ease: "back.out(3)" });
  };
  const fire = () => {
    if (!all) return;
    const finish = () => { onConfirm(); close(); };
    if (!card.current || reduced()) return finish();
    gsap.fromTo(card.current, { x: 0 }, { keyframes: { x: [0, -7, 6, -4, 3, 0] }, duration: 0.36, ease: "none", onComplete: finish });
  };

  return (
    <div className={`sc sc-${tone}${open ? " open" : ""}`}>
      {!open && <button className={className} disabled={disabled} onClick={() => setOpen(true)} aria-expanded={false}>{label}</button>}
      {open && (
        <div className="sc-panel" ref={panel} role="group" aria-label={title}>
          <div className={`sc-card${ticks.some(Boolean) ? " compact" : ""}`} ref={card}>
            <span className="sc-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M9 2 17 16H1L9 2Z" /><path d="M9 7v4M9 13.2v.4" /></svg></span>
            <div><b>{title}</b><span className="sc-stake">{stake}</span><small>{stakeSub}</small></div>
          </div>
          <ul className="sc-list">
            {items.map((s, i) => (
              <li key={i} className="sc-item">
                <button type="button" role="checkbox" aria-checked={ticks[i]} className={ticks[i] ? "on" : ""} onClick={(e) => tick(i, e)}>
                  <span className="sc-box" aria-hidden="true">{ticks[i] && <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2"><path d="m2 6.5 2.6 2.4L10 3" /></svg>}</span>
                  <span>{s}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="sc-acts">
            <button type="button" className="btn" onClick={close}>{cancel}</button>
            <button type="button" ref={go} className={`btn sc-go${all ? " ready" : ""}`} disabled={!all || disabled} onClick={fire}>{confirm}</button>
          </div>
        </div>
      )}
    </div>
  );
}
