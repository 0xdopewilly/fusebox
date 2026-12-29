"use client";
import { useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";

export type Step = { key: string; title: React.ReactNode; short: string; icon: React.ReactNode; done: boolean; note?: React.ReactNode; body: React.ReactNode };

/**
 * One list of steps with one open at a time (after @nickpyl's "Wallet onboarding with colour-shifting steps" on
 * Kites Motion): the open title is large and the closed ones small, the same text scaled from its left edge; the light
 * at the top takes each step's colour (lime, white-lime, deep green, back to lime) over 300 ms; the next button's
 * label blurs between steps. Above the list sits a steps indicator (after @guerriero_se's "Steps indicator that
 * expands to icons"): thin dashes that grow into round icons on hover or focus, so you can jump to any step.
 * Every body stays mounted, so nothing typed is lost when a step closes.
 */
const LIGHT = ["#bbfe2f", "#eaffc0", "#2f6b12", "#8fd11c", "#bbfe2f"];

export default function StepList({ steps, open, setOpen, nextLabel, doneLabel, stepWord }: {
  steps: Step[]; open: number; setOpen: (i: number) => void; nextLabel: (s: Step) => string; doneLabel: string; stepWord: (i: number, n: number) => string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const bodies = useRef<(HTMLDivElement | null)[]>([]);
  const first = useRef(true);
  const [label, setLabel] = useState(open < steps.length - 1 ? nextLabel(steps[open + 1]) : doneLabel);
  const lab = useRef<HTMLSpanElement>(null);

  // bodies: the open one grows to its height, the rest close (spring-like ease, as the original's 247/28 spring)
  useEffect(() => {
    const r = reduced() || first.current;
    bodies.current.forEach((b, i) => {
      if (!b) return;
      gsap.killTweensOf(b);
      if (i === open) gsap.to(b, { height: "auto", autoAlpha: 1, duration: r ? 0 : 0.55, ease: "back.out(1.05)" });
      else gsap.to(b, { height: 0, autoAlpha: 0, duration: r ? 0 : 0.4, ease: "power3.out" });
    });
    root.current?.style.setProperty("--ow-l", LIGHT[open % LIGHT.length]);
    // the button label blurs out, swaps, and blurs back in
    const next = open < steps.length - 1 ? nextLabel(steps[open + 1]) : doneLabel;
    if (r || !lab.current) setLabel(next);
    else gsap.timeline()
      .to(lab.current, { autoAlpha: 0, filter: "blur(4px)", duration: 0.14, ease: "power1.in", onComplete: () => setLabel(next) })
      .to(lab.current, { autoAlpha: 1, filter: "blur(0px)", duration: 0.2, ease: "power1.out" });
    first.current = false;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (i: number) => {
    if (i === open) return;
    setOpen(i);
    const el = root.current?.querySelectorAll(".sl-step")[i] as HTMLElement | undefined;
    if (el && el.getBoundingClientRect().top < 80) el.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" });
  };

  return (
    <div className="sl" ref={root} style={{ "--ow-l": LIGHT[open % LIGHT.length] } as React.CSSProperties}>
      <i className="sl-light" aria-hidden="true" />
      <div className="sl-top">
        <span className="sl-count">{stepWord(open + 1, steps.length)}</span>
        <div className="sl-ind" role="tablist" aria-label={stepWord(open + 1, steps.length)}>
          {steps.map((s, i) => (
            <button key={s.key} role="tab" aria-selected={i === open} aria-label={s.short} title={s.short} onClick={() => go(i)}
              className={`${i === open ? "on" : ""}${s.done ? " done" : ""}`} style={{ "--i": i } as React.CSSProperties}>
              <span className="sl-dash" aria-hidden="true" />
              <span className="sl-ic" aria-hidden="true">{s.icon}</span>
            </button>
          ))}
        </div>
      </div>
      <ol className="sl-list">
        {steps.map((s, i) => (
          <li key={s.key} className={`sl-step${i === open ? " open" : ""}${s.done ? " done" : ""}`}>
            <button className="sl-head" onClick={() => go(i)} aria-expanded={i === open}>
              <span className="sl-mark" aria-hidden="true">{s.done ? <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2"><path d="m2 6.5 2.6 2.4L10 3" /></svg> : null}</span>
              <span className="sl-title"><span>{s.title}</span></span>
              {i !== open && s.note ? <span className="sl-note">{s.note}</span> : null}
            </button>
            <div className="sl-body" ref={(el) => { bodies.current[i] = el; }} inert={i !== open} style={i === open ? undefined : { height: 0, opacity: 0, visibility: "hidden" }}>
              <div className="sl-in">{s.body}</div>
            </div>
          </li>
        ))}
      </ol>
      {open < steps.length - 1 && (
        <button className="btn sl-next" onClick={() => go(open + 1)}><span ref={lab}>{label}</span> <span className="k">→</span></button>
      )}
    </div>
  );
}
