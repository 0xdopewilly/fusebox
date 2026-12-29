"use client";
import { useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";

/**
 * Press and hold to approve (after @nickpyl's "Hold to sign a document" on Kites Motion). Holding sweeps a lime fill
 * across the button over 1.2 s; letting go early drains it at twice the speed. When the fill lands, the label
 * dissolves (blur and fade), a tick settles in with a small bounce, and onHold runs. Space and Enter hold too.
 * With reduced motion a plain click confirms.
 */
export default function HoldButton({ label, doneLabel, hint, onHold, disabled, ms = 1200 }: {
  label: string; doneLabel: string; hint: string; onHold: () => void; disabled?: boolean; ms?: number;
}) {
  const fill = useRef<HTMLSpanElement>(null);
  const lab = useRef<HTMLSpanElement>(null);
  const ok = useRef<HTMLSpanElement>(null);
  const tw = useRef<gsap.core.Tween | null>(null);
  const [done, setDone] = useState(false);
  const fired = useRef(false);

  useEffect(() => () => { tw.current?.kill(); }, []);
  // a new payment (or a failed signature) re-arms the button
  useEffect(() => { if (!disabled && done) { const id = setTimeout(() => reset(), 2400); return () => clearTimeout(id); } }, [disabled, done]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => {
    fired.current = false; setDone(false);
    gsap.set(fill.current, { "--p": 0 });
    gsap.set([lab.current, fill.current?.firstChild ?? null], { autoAlpha: 1, filter: "blur(0px)", y: 0 });
    gsap.set(ok.current, { autoAlpha: 0, scale: 0.6 });
  };
  const land = () => {
    if (fired.current) return; fired.current = true; setDone(true);
    const r = reduced();
    gsap.timeline()
      .to([lab.current, fill.current?.firstChild ?? null], { autoAlpha: 0, filter: r ? "none" : "blur(6px)", y: r ? 0 : -4, duration: r ? 0.01 : 0.22, ease: "power1.in" })
      .fromTo(ok.current, { autoAlpha: 0, scale: 0.6 }, { autoAlpha: 1, scale: 1, duration: r ? 0.01 : 0.45, ease: "back.out(2.4)" }, "-=0.05");
    onHold();
  };
  const press = () => {
    if (disabled || fired.current) return;
    if (reduced()) return land();
    tw.current?.kill();
    const cur = Number(gsap.getProperty(fill.current, "--p")) || 0;
    tw.current = gsap.to(fill.current, { "--p": 1, duration: (ms / 1000) * (1 - cur), ease: "none", onComplete: land });
  };
  const release = () => {
    if (fired.current || reduced()) return;
    tw.current?.kill();
    const cur = Number(gsap.getProperty(fill.current, "--p")) || 0;
    tw.current = gsap.to(fill.current, { "--p": 0, duration: (ms / 2000) * cur, ease: "power2.out" });
  };

  return (
    <button type="button" className={`hold${done ? " done" : ""}`} disabled={disabled && !done} aria-description={hint}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); press(); }} onPointerUp={release} onPointerCancel={release} onPointerLeave={release}
      onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); press(); } }}
      onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") release(); }}
      onClick={() => { if (reduced()) press(); }} onContextMenu={(e) => e.preventDefault()}>
      <span className="hold-fill" ref={fill} aria-hidden="true"><span className="hold-lab2">{label}</span></span>
      <span className="hold-lab" ref={lab}>{label}</span>
      <span className="hold-ok" ref={ok} aria-hidden={!done}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"><path d="m2.5 8.5 3.6 3.3L13.5 4" /></svg>{doneLabel}
      </span>
    </button>
  );
}
