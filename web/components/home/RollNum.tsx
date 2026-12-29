"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Digits that roll into place (after @mbarvian's Number Flow on Kites Motion): every digit is a 0–9 column that slides,
 * separators stay put. The display face has proportional figures, so each column's width follows the digit it lands
 * on (a "1" is narrower than a "0") and glides there with the roll. It starts at zero and rolls once the value is known.
 */
export default function RollNum({ value, className = "" }: { value: string | null; className?: string }) {
  const [shown, setShown] = useState<string | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (value == null) return;
    // paint the zeros first, then the value, so the columns have somewhere to roll from
    setShown(value.replace(/\d/g, "0"));
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(value)));
    return () => cancelAnimationFrame(id);
  }, [value]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => el.querySelectorAll<HTMLElement>(".h-dg").forEach((dg) => {
      const n = Number(dg.dataset.d);
      const cell = dg.firstElementChild?.children[n] as HTMLElement | undefined;
      if (cell) dg.style.width = `${cell.getBoundingClientRect().width}px`;
    });
    fit();
    // widths measured in the fallback face are wrong once the display face arrives
    let live = true;
    document.fonts?.ready.then(() => live && fit());
    return () => { live = false; };
  }, [shown]);
  if (value == null) return <span className={`h-num ${className}`}>–</span>;
  const s = shown ?? value;
  let d = 0;
  return (
    <span className={`h-num ${className}`} ref={ref}>
      <span className="sr">{value}</span>
      {Array.from(s).map((ch, i) => {
        if (!/\d/.test(ch)) return <span key={i} aria-hidden="true">{ch}</span>;
        const k = d++;
        return (
          <span className="h-dg" key={i} data-d={ch} aria-hidden="true" style={{ transitionDelay: `${k * 45}ms` }}>
            <span style={{ transform: `translateY(-${Number(ch) * 10}%)`, transitionDelay: `${k * 45}ms` }}>
              {"0123456789".split("").map((n) => <span key={n}>{n}</span>)}
            </span>
          </span>
        );
      })}
    </span>
  );
}
