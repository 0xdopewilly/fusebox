"use client";
import { useEffect, useRef } from "react";
import { gsap, reduced } from "@/lib/gsap";
import NumFlow from "./NumFlow";

/**
 * A wall of round dials in motion (after @desdivj's "Twenty-eight round dials in motion" on Kites Motion), one dial per
 * live check. Black discs with white marks and lime as the only accent; a check that needs a look turns its disc white,
 * one that is down gets a red ring. Every dial runs off one shared 4 s clock, written straight to SVG attributes from a
 * single requestAnimationFrame (no React state per frame), paused while the wall is off screen. The motion is honest:
 * the outer arc counts down to the next refresh, needles stop at the measured latency, rings of dots are the real
 * count. With reduced motion the wall is a still frame.
 */
export type DialKind = "latency" | "state" | "count" | "money";
export interface DialItem { key: string; kind: DialKind; level: "ok" | "warn" | "down"; name: string; value: string; centre: string; unit?: string; ms?: number; n?: number; lit?: number; word: string }

const R = 100;
const polar = (r: number, deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return [+(R + r * Math.cos(a)).toFixed(2), +(R + r * Math.sin(a)).toFixed(2)] as const; };
const arc = (r: number, a0: number, a1: number) => {
  const [x0, y0] = polar(r, a0), [x1, y1] = polar(r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

function Face({ d }: { d: DialItem }) {
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const [x0, y0] = polar(i % 5 ? 88 : 85, i * 6), [x1, y1] = polar(91, i * 6);
    return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className={i % 5 ? "dl-t" : "dl-t5"} />;
  });
  let inner: React.ReactNode = null;
  if (d.kind === "latency") {
    // a 270° scale, 0 to 1,000 ms; the needle settles on the measured time
    const v = Math.min(1, (d.ms ?? 0) / 1000);
    inner = (
      <>
        <path d={arc(70, -135, 135)} className="dl-scale" />
        {v > 0.005 && <path d={arc(70, -135, -135 + 270 * v)} className="dl-fill" pathLength={1} data-fill />}
        {[0, 250, 500, 750, 1000].map((m) => { const [x, y] = polar(58, -135 + 270 * (m / 1000)); return <text key={m} x={x} y={y + 3} className="dl-num">{m ? `${m / 1000}s`.replace("0.", ".") : "0"}</text>; })}
        <g data-needle={-135 + 270 * v}><line x1={R} y1={R + 10} x2={R} y2={R - 66} className="dl-needle" /></g>
        <circle cx={R} cy={R} r={4} className="dl-hub" />
        <circle r={2.6} className="dl-orbit" data-orbit="84" />
      </>
    );
  } else if (d.kind === "count") {
    // one dot per item (up to 96), the highlighted share in lime; a light runs round them on the shared clock
    const n = Math.max(1, Math.min(96, d.n ?? 1));
    inner = <g data-chase={n}>{Array.from({ length: n }, (_, i) => { const [x, y] = polar(74, (i / n) * 360); return <circle key={i} cx={x} cy={y} r={n > 60 ? 1.6 : 2.4} className={i < (d.lit ?? 0) ? "dl-dot on" : "dl-dot"} />; })}</g>;
  } else if (d.kind === "money") {
    inner = (
      <>
        <g data-spin="1" style={{ transformOrigin: "100px 100px" }}><circle cx={R} cy={R} r={74} className="dl-dash" /></g>
        <g data-spin="-0.5" style={{ transformOrigin: "100px 100px" }}><circle cx={R} cy={R} r={66} className="dl-dash2" /></g>
      </>
    );
  } else {
    // a state: rings breathing out from the centre, one every 4 s, offset by a third
    inner = <>{[0, 1, 2].map((k) => <circle key={k} cx={R} cy={R} r={70} className="dl-ring" data-pulse={k / 3} />)}</>;
  }
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <circle cx={R} cy={R} r={98} className="dl-disc" />
      {ticks}
      <path d={arc(95, 0, 359.99)} className="dl-count" pathLength={1} data-count />
      {inner}
    </svg>
  );
}

export default function DialWall({ items, at, every = 30_000 }: { items: DialItem[]; at: number; every?: number }) {
  const root = useRef<HTMLDivElement>(null);
  const atRef = useRef(at);
  atRef.current = at;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const still = reduced();
    // needles and gauge fills settle on their values (a short overshoot, like a meter)
    const needles = [...el.querySelectorAll<SVGGElement>("[data-needle]")];
    const fills = [...el.querySelectorAll<SVGPathElement>("[data-fill]")];
    if (still) needles.forEach((n) => gsap.set(n, { rotation: Number(n.dataset.needle), svgOrigin: "100 100" }));
    else {
      needles.forEach((n, i) => gsap.fromTo(n, { rotation: -135, svgOrigin: "100 100" }, { rotation: Number(n.dataset.needle), svgOrigin: "100 100", duration: 1.4, ease: "elastic.out(1, 0.55)", delay: 0.3 + i * 0.06 }));
      fills.forEach((f, i) => gsap.fromTo(f, { strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.1, ease: "power3.out", delay: 0.3 + i * 0.06 }));
    }
    const counts = [...el.querySelectorAll<SVGPathElement>("[data-count]")];
    const orbits = [...el.querySelectorAll<SVGCircleElement>("[data-orbit]")];
    const spins = [...el.querySelectorAll<SVGGElement>("[data-spin]")];
    const pulses = [...el.querySelectorAll<SVGCircleElement>("[data-pulse]")];
    const chases = [...el.querySelectorAll<SVGGElement>("[data-chase]")].map((g) => [...g.children] as SVGCircleElement[]);
    counts.forEach((c) => { c.style.strokeDasharray = "1"; });
    const frame = (now: number) => {
      const t = (now % 4000) / 4000;
      const left = Math.max(0, 1 - (Date.now() - atRef.current) / every);
      counts.forEach((c) => { c.style.strokeDashoffset = String(1 - left); });
      orbits.forEach((o) => { const [x, y] = polar(Number(o.dataset.orbit), t * 360); o.setAttribute("cx", x.toFixed(2)); o.setAttribute("cy", y.toFixed(2)); });
      spins.forEach((s) => { s.style.transform = `rotate(${t * 90 * Number(s.dataset.spin)}deg)`; });
      pulses.forEach((p) => { const k = (t + Number(p.dataset.pulse)) % 1; p.setAttribute("r", (48 + 26 * k).toFixed(2)); p.style.opacity = String((1 - k) * 0.9); });
      chases.forEach((dots) => { const head = t * dots.length; dots.forEach((d, i) => { const dist = (head - i + dots.length) % dots.length; d.style.opacity = String(dist < 6 ? 1 - dist / 8 : 0.28); }); });
    };
    if (still) { frame(1300); return; }
    let raf = 0, on = false;
    const loop = (now: number) => { frame(now); raf = requestAnimationFrame(loop); };
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !on) { on = true; raf = requestAnimationFrame(loop); } else if (!e.isIntersecting && on) { on = false; cancelAnimationFrame(raf); } });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); gsap.killTweensOf([...needles, ...fills]); };
  }, [items.map((i) => `${i.key}:${i.ms}:${i.n}`).join(), every]);
  return (
    <div className="dl-wall" ref={root}>
      {items.map((d) => (
        <figure className={`dl ${d.level} k-${d.kind}`} key={d.key} title={d.value}>
          <div className="dl-face">
            <Face d={d} />
            <div className="dl-mid">
              {d.centre === d.word
                ? <><svg className="dl-glyph" viewBox="0 0 24 24" aria-hidden="true">{d.level === "ok" ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : d.level === "warn" ? <path d="M12 5v9M12 18.5v.5" /> : <path d="M6 6l12 12M18 6L6 18" />}</svg><span className="dl-word">{d.word}</span></>
                : <>{d.centre !== d.word && <span className="dl-word">{d.word}</span>}<b className={d.centre.length > 6 ? "long" : ""}><NumFlow value={d.centre} /></b></>}
              {d.unit ? <small className="dl-unit">{d.unit}</small> : null}
            </div>
          </div>
          <figcaption><span>{d.name}</span><small>{d.value}</small></figcaption>
        </figure>
      ))}
    </div>
  );
}
