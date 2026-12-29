"use client";
import { useLayoutEffect, useRef } from "react";

/**
 * Odometer digits: each digit is a 0-9 column that rolls to its value. The display face has proportional figures, so
 * each column takes the width of the digit it shows (a "1" is about half a "0") instead of the widest one.
 */
export default function Digits({ value }: { value: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => el.querySelectorAll<HTMLElement>(".digit").forEach((dg) => {
      const cell = dg.firstElementChild?.children[Number(dg.dataset.d)] as HTMLElement | undefined;
      if (cell) dg.style.width = `${cell.getBoundingClientRect().width}px`;
    });
    fit();
    let live = true;
    document.fonts?.ready.then(() => live && fit());
    return () => { live = false; };
  }, [value]);
  return (
    <span className="digits" ref={ref}>
      <span className="sr">{value}</span>
      {value.split("").map((ch, i) =>
        /\d/.test(ch) ? (
          <span className="digit" key={i} data-d={ch} aria-hidden="true">
            <span style={{ transform: `translateY(-${Number(ch) * 1.45}em)` }}>
              {"0123456789".split("").map((d) => <span key={d} style={{ display: "block", height: "1.45em", width: "max-content" }}>{d}</span>)}
            </span>
          </span>
        ) : (
          <span key={i} aria-hidden="true">{ch}</span>
        ),
      )}
    </span>
  );
}
