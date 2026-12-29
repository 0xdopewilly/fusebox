"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Number flow (after @mbarvian on Kites Motion): every digit is a 0 to 9 column that rolls to its value, separators and
 * units stay put, and each column takes the width of the digit it lands on (the display face has proportional figures).
 * It rolls up from zeros the first time, then between values whenever the number changes.
 */
export default function NumFlow({ value, className = "" }: { value: string | number | null | undefined; className?: string }) {
  const v = value == null ? null : String(value);
  const [shown, setShown] = useState<string | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (v == null) return;
    if (!first.current) { setShown(v); return; }
    first.current = false;
    setShown(v.replace(/\d/g, "0"));
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(v)));
    return () => cancelAnimationFrame(id);
  }, [v]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => el.querySelectorAll<HTMLElement>(".nflow-d").forEach((dg) => {
      const cell = dg.firstElementChild?.children[Number(dg.dataset.d)] as HTMLElement | undefined;
      if (cell) dg.style.width = `${cell.getBoundingClientRect().width}px`;
    });
    fit();
    let live = true;
    document.fonts?.ready.then(() => live && fit());
    return () => { live = false; };
  }, [shown]);
  if (v == null) return <span className={`nflow ${className}`}>–</span>;
  const s = shown ?? v;
  // digits are keyed from the right, so 99 → 100 adds a column on the left instead of re-rolling every digit
  const chars = Array.from(s);
  let d = 0;
  return (
    <span className={`nflow ${className}`} ref={ref}>
      <span className="sr">{v}</span>
      {chars.map((ch, i) => {
        const key = chars.length - i;
        if (!/\d/.test(ch)) return <span key={`c${key}`} aria-hidden="true">{ch}</span>;
        const k = d++;
        return (
          <span className="nflow-d" key={`d${key}`} data-d={ch} aria-hidden="true" style={{ transitionDelay: `${k * 35}ms` }}>
            <span style={{ transform: `translateY(-${Number(ch) * 10}%)`, transitionDelay: `${k * 35}ms` }}>
              {"0123456789".split("").map((n) => <span key={n}>{n}</span>)}
            </span>
          </span>
        );
      })}
    </span>
  );
}
