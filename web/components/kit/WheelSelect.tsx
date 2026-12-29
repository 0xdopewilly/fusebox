"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * A select that spins like a wheel (after @jh3yy's "Custom select that spins like a wheel" on Kites Motion). Closed,
 * it is one bar: a dim lead word and the current choice. Open, the choices stand in a column on either side of the bar
 * and scroll through it with mandatory snapping; each row fades and blurs with its distance from the bar (1, .6 / .5px,
 * .38 / 2px, .12 / 5px), the lead word dims, and the bar keeps its width. Arrows move one row, Enter picks the row in
 * the bar, Escape closes, a click on a row picks it. With reduced motion rows jump instead of gliding.
 */
export interface WheelOption { value: string; label: string }

const ROW = 44, SEEN = 3;

export default function WheelSelect({ lead, placeholder, options, onPick, label }: { lead: string; placeholder: string; options: WheelOption[]; onPick: (v: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // opacity and blur by distance from the bar, written straight to each row on scroll
  const paint = useCallback(() => {
    const el = box.current, ls = list.current;
    if (!el || !ls) return;
    const mid = el.scrollTop / ROW;
    setAt(Math.max(0, Math.min(options.length - 1, Math.round(mid))));
    [...ls.children].forEach((r, i) => {
      const d = Math.abs(i - mid);
      const o = d < 1 ? 1 - 0.4 * d : d < 2 ? 0.6 - 0.22 * (d - 1) : d < 3 ? 0.38 - 0.26 * (d - 2) : 0.12;
      const b = d < 1 ? 0.5 * d : d < 2 ? 0.5 + 1.5 * (d - 1) : d < 3 ? 2 + 3 * (d - 2) : 5;
      (r as HTMLElement).style.opacity = String(o);
      (r as HTMLElement).style.filter = b > 0.05 ? `blur(${b.toFixed(2)}px)` : "none";
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open || !box.current) return;
    box.current.scrollTop = 0;
    paint();
    box.current.focus({ preventScroll: true });
  }, [open, paint]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const go = (i: number) => box.current?.scrollTo({ top: i * ROW, behavior: still ? "auto" : "smooth" });
  const pick = (i: number) => { const o = options[i]; if (!o) return; setOpen(false); onPick(o.value); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); go(Math.min(options.length - 1, at + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); go(Math.max(0, at - 1)); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(at); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
  };

  return (
    <div className={`wh${open ? " open" : ""}`} ref={root}>
      <span className="wh-lead" aria-hidden="true">{lead}</span>
      {!open ? (
        <button type="button" className="wh-bar" aria-haspopup="listbox" aria-label={label} onClick={() => setOpen(true)}>
          <span className="wh-ph">{placeholder}</span>
          <svg viewBox="0 0 12 16" aria-hidden="true"><path d="M3 6l3-3 3 3M3 10l3 3 3-3" /></svg>
        </button>
      ) : (
        <div className="wh-open">
          <div className="wh-bar on" aria-hidden="true"><svg viewBox="0 0 16 12"><path d="M15 6H2M6 1.5L1.5 6 6 10.5" /></svg></div>
          <div className="wh-box" ref={box} tabIndex={0} role="listbox" aria-label={label} aria-activedescendant={`wh-${at}`} onScroll={paint} onKeyDown={key}
            style={{ height: ROW * (SEEN * 2 + 1), paddingBlock: ROW * SEEN, top: -ROW * SEEN }}>
            <div ref={list}>
              {options.map((o, i) => (
                <div key={o.value} id={`wh-${i}`} role="option" aria-selected={i === at} className="wh-row" onClick={() => (i === at ? pick(i) : go(i))}>{o.label}</div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
