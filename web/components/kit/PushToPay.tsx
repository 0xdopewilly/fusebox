"use client";
import { useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";

/**
 * Push the button up to pay (after @suriadesign's "Swipe to send money with a glowing launch" on Kites Motion), in
 * Fusebox lime. The whole button follows the pointer straight up, at most 52 px with growing resistance, and its edges
 * shine; past 40 px it is armed and an outline below says release. Letting go early springs it back. Releasing armed
 * runs onSend: the button sinks, "Sending to …" is written letter by letter (lime turning white), and a soft lime
 * chevron rises through smoke and hangs there while the fuses decide. When `state` turns to paid, a ring of light grows
 * from the centre and stays as a breathing lime edge; stopped does the same in red. Enter or Space pays from the
 * keyboard. With reduced motion there is no chevron, smoke or ring, only fades.
 */
export default function PushToPay({ label, armedLabel, sending, state, onSend, disabled, paidLabel, stoppedLabel }: {
  label: string; armedLabel: string; sending: string; paidLabel?: string; stoppedLabel?: string; state: "idle" | "sending" | "paid" | "stopped"; onSend: () => void; disabled?: boolean;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y0: number; id: number } | null>(null);
  const [lift, setLift] = useState(0);
  const armed = lift >= 40;

  const resist = (d: number) => 52 * (1 - Math.exp(-Math.max(0, d) / 60));
  const fire = () => { if (disabled) return; onSend(); };
  const settle = () => { gsap.to({ v: lift }, { v: 0, duration: 0.5, ease: "back.out(2)", onUpdate() { setLift(this.targets()[0].v); } }); };

  // the launch: letters, then the chevron and smoke; driven from one timeline
  useEffect(() => {
    const el = root.current; if (!el) return;
    if (state !== "sending") return;
    if (reduced()) return;
    const tl = gsap.timeline();
    tl.fromTo(el.querySelectorAll(".pp-say i"), { autoAlpha: 0, color: "#bbfe2f" }, { autoAlpha: 1, color: "#f2f2ee", duration: 0.3, stagger: 0.03, ease: "none" }, 0.15)
      .fromTo(el.querySelector(".pp-smoke"), { autoAlpha: 0, scaleY: 0.3 }, { autoAlpha: 1, scaleY: 1, duration: 0.6, ease: "power2.out" }, 0.2)
      .fromTo(el.querySelector(".pp-arrow"), { y: 160, autoAlpha: 0, scale: 1 }, { y: 0, autoAlpha: 1, duration: 0.3, ease: "power3.out" }, 0.38)
      .to(el.querySelector(".pp-arrow"), { scale: 0.7, duration: 1.3, ease: "sine.out" }, 0.7);
    return () => { tl.kill(); };
  }, [state]);
  // the result: the arrow shoots off, a ring grows past the edges and stays as a glow
  useEffect(() => {
    const el = root.current; if (!el || (state !== "paid" && state !== "stopped")) return;
    if (reduced()) return;
    const tl = gsap.timeline();
    tl.to(el.querySelector(".pp-arrow"), { y: -220, autoAlpha: 0, duration: 0.2, ease: "power2.in" })
      .to([el.querySelector(".pp-smoke"), el.querySelector(".pp-say")], { autoAlpha: 0, duration: 0.2 }, 0)
      .fromTo(el.querySelector(".pp-ring"), { scale: 0.05, autoAlpha: 1 }, { scale: 1.6, autoAlpha: 0, duration: 0.7, ease: "power2.out" }, 0.25)
      .fromTo(el.querySelector(".pp-edge"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4 }, 0.55)
      .fromTo(el.querySelector(".pp-done"), { autoAlpha: 0, scale: 1.06, filter: "blur(6px)" }, { autoAlpha: 1, scale: 1, filter: "blur(0px)", duration: 0.35, ease: "power2.out" }, 0.3);
    return () => { tl.kill(); };
  }, [state]);

  return (
    <div className={`pp pp-${state}${armed ? " armed" : ""}`} ref={root}>
      <i className="pp-edge" aria-hidden="true" />
      <i className="pp-floor" aria-hidden="true" style={{ opacity: 0.35 + lift / 80 }} />
      {state !== "idle" && <>
        <i className="pp-smoke" aria-hidden="true" />
        <i className="pp-arrow" aria-hidden="true"><svg viewBox="0 0 120 80" width="120" height="80"><path d="M14 58 60 14l46 44" fill="none" stroke="#f6ffe0" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" /><path d="M60 16v56" stroke="#f6ffe0" strokeWidth="10" strokeLinecap="round" /></svg></i>
        <p className="pp-say" role="status" aria-hidden={state !== "sending"}>{Array.from(sending).map((c, i) => <i key={i}>{c}</i>)}</p>
      </>}
      {(state === "paid" || state === "stopped") && <i className="pp-ring" aria-hidden="true" />}
      {state === "idle" && <>
        <span className="pp-outline" aria-hidden="true" style={{ opacity: armed ? 1 : 0 }}><span>{armedLabel}</span></span>
        <button ref={btn} type="button" className="pp-btn" disabled={disabled} style={{ transform: `translateY(${-lift}px)`, "--shine": Math.min(1, lift / 40) } as React.CSSProperties}
          onPointerDown={(e) => { if (disabled) return; drag.current = { y0: e.clientY, id: e.pointerId }; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (!drag.current) return; setLift(resist(drag.current.y0 - e.clientY)); }}
          onPointerUp={() => { if (!drag.current) return; drag.current = null; if (armed) { setLift(0); fire(); } else settle(); }}
          onPointerCancel={() => { drag.current = null; settle(); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(); } }}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M7 12V2M2.5 6.5 7 2l4.5 4.5" /></svg>{label}
        </button>
      </>}
      {(state === "paid" || state === "stopped") && <span className="pp-done" aria-hidden="true">
        {state === "paid" ? <svg width="34" height="34" viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="3"><path d="m7 18 7 6L27 10" /></svg> : <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" strokeWidth="3"><path d="M7 7l16 16M23 7 7 23" /></svg>}
        <b>{state === "paid" ? paidLabel : stoppedLabel}</b>
      </span>}
    </div>
  );
}
