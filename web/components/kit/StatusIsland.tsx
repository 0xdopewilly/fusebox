"use client";
import { useEffect, useState } from "react";

/**
 * Agent status island with pixel icons (after @k_grajeda on Kites Motion): a black pill that narrates what an agent
 * did. A quiet grey line on top (the step before), a live line below with a tiny 3 by 3 pixel icon that changes colour
 * with the news: lime when money went through, red when a fuse stopped it. Lines step forward every few seconds; the
 * new one blurs in while the old one lifts away, and the pill's width eases to fit. Paused in a hidden tab; with
 * reduced motion the lines simply swap.
 */
export interface IslandLine { top: string; main: string; tone: "ok" | "no" | "idle" }
const ICON: Record<IslandLine["tone"], number[]> = { ok: [0, 1, 0, 1, 1, 1, 0, 1, 0], no: [1, 0, 1, 0, 1, 0, 1, 0, 1], idle: [0, 0, 0, 1, 1, 1, 0, 0, 0] };

export default function StatusIsland({ lines, every = 3400, label }: { lines: IslandLine[]; every?: number; label: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (lines.length < 2) return;
    const id = window.setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % lines.length); }, every);
    return () => clearInterval(id);
  }, [lines.length, every]);
  const l = lines[Math.min(i, lines.length - 1)];
  if (!l) return null;
  return (
    <div className={`isl ${l.tone}`} role="status" aria-label={label}>
      <span className="isl-top" key={`t${i}`}>{l.top}</span>
      <span className="isl-main" key={`m${i}`}>
        <span className="isl-ico" aria-hidden="true">{ICON[l.tone].map((on, k) => <i key={k} className={on ? "on" : ""} style={{ animationDelay: `${(k % 3) * 120 + Math.floor(k / 3) * 60}ms` }} />)}</span>
        {l.main}
      </span>
    </div>
  );
}
