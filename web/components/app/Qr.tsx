"use client";
import { useMemo } from "react";
import { encode } from "uqr";

/** A QR code as one SVG path: dark modules on a light tile, so any phone camera reads it. */
export default function Qr({ text, label, className = "pair-qr" }: { text: string; label: string; className?: string }) {
  const { d, n } = useMemo(() => {
    const q = encode(text, { ecc: "M", border: 2 });
    let d = "";
    q.data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z`; }));
    return { d, n: q.data.length };
  }, [text]);
  return (
    <svg className={className} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      <rect width={n} height={n} fill="#f2f2ee" />
      <path d={d} fill="#050505" />
    </svg>
  );
}
