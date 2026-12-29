"use client";
import { useEffect, useRef } from "react";

/**
 * Pixel thinking indicator (after @uixamjad on Kites Motion): a 7 by 7 matrix of dots that never goes fully dark.
 * Two rings of heat breathe out from the centre, 1330 ms apart, and packets walk in from the edges one square every
 * 440 ms, leaving a fading trail and a small plus flash where they land. Rebranded to Fusebox: the heat ramp runs from
 * a dark olive through lime to near white, so it reads as current reaching the chip. Canvas, paused offscreen and in a
 * hidden tab; with reduced motion it holds one still ring.
 */
const N = 7, C = 3;
// heat ramp, 0 to 1: resting olive, dark lime, lime, pale lime, white
const RAMP: [number, number, number][] = [[22, 28, 12], [52, 78, 8], [120, 178, 20], [187, 254, 47], [240, 255, 214]];
const ramp = (h: number) => {
  const x = Math.max(0, Math.min(1, h)) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x)), f = x - i;
  const a = RAMP[i], b = RAMP[i + 1];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
};

interface Packet { path: [number, number][]; born: number }
function newPacket(now: number): Packet {
  const side = Math.floor(Math.random() * 4), k = Math.floor(Math.random() * N);
  let [x, y] = side === 0 ? [k, 0] : side === 1 ? [N - 1, k] : side === 2 ? [k, N - 1] : [0, k];
  const path: [number, number][] = [[x, y]];
  while (x !== C || y !== C) {
    // step along the longer axis first, with a little wander, so paths look hand-routed
    if (Math.abs(x - C) >= Math.abs(y - C) && x !== C) x += Math.sign(C - x); else y += Math.sign(C - y);
    path.push([x, y]);
  }
  return { path, born: now };
}

export default function PixelThink({ size = 9.5, gap = 4.5, label, className = "" }: { size?: number; gap?: number; label?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const side = N * size + (N - 1) * gap, pad = 6;
    cv.width = Math.round((side + pad * 2) * dpr); cv.height = cv.width;
    cv.style.width = cv.style.height = `${side + pad * 2}px`;
    ctx.scale(dpr, dpr);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const trail = new Float32Array(N * N);
    const packets: Packet[] = [];
    let raf = 0, last = performance.now(), nextPacket = last + 200, seen = true, t0 = last;
    const draw = (now: number) => {
      const dt = Math.min(64, now - last); last = now;
      const t = now - t0;
      const decay = Math.exp(-dt / 420);
      for (let i = 0; i < trail.length; i++) trail[i] *= decay;
      if (!still && now >= nextPacket) { packets.push(newPacket(now)); nextPacket = now + 660; }
      const flash = new Float32Array(N * N);
      for (let p = packets.length - 1; p >= 0; p--) {
        const pk = packets[p], step = Math.floor((now - pk.born) / 440);
        if (step >= pk.path.length) {
          // landed: a plus around the centre, then gone
          const age = now - (pk.born + pk.path.length * 440);
          const a = Math.exp(-age / 160) * 0.9;
          for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) flash[(C + dy) * N + C + dx] = Math.max(flash[(C + dy) * N + C + dx], a * (dx || dy ? 0.7 : 1));
          if (age > 500) packets.splice(p, 1);
          continue;
        }
        const [x, y] = pk.path[step];
        trail[y * N + x] = 1;
      }
      ctx.clearRect(0, 0, side + pad * 2, side + pad * 2);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const d = Math.hypot(x - C, y - C);
        let heat = 0;
        for (const off of [0, 1330]) {
          const r = still ? 2.2 : 5.2 * (((t + off) % 2660) / 1330) / 2;
          heat = Math.max(heat, 1.05 * Math.exp(-(((d - r) / 0.6) ** 2)) * (1 - 0.09 * r));
        }
        heat = Math.max(heat * 0.85, trail[y * N + x] * 0.95, flash[y * N + x]);
        const cx = pad + x * (size + gap) + size / 2, cy = pad + y * (size + gap) + size / 2;
        const s = size * (heat > 0.6 ? 1 + (heat - 0.6) * 0.25 : 1);
        ctx.shadowBlur = heat > 0.6 ? 6 : 0;
        ctx.shadowColor = heat > 0.6 ? "rgba(187,254,47,.55)" : "transparent";
        ctx.fillStyle = ramp(0.04 + heat * 0.96);
        ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
      }
      if (!still && seen && !document.hidden) raf = requestAnimationFrame(draw);
    };
    const start = () => { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(draw); };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) start(); });
    io.observe(cv);
    const vis = () => { if (!document.hidden && seen) start(); };
    document.addEventListener("visibilitychange", vis);
    start();
    return () => { cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener("visibilitychange", vis); };
  }, [size, gap]);
  return (
    <div className={`pk ${className}`} role="status">
      <canvas ref={ref} aria-hidden="true" />
      {label && <span className="pk-l" data-text={label}>{label}</span>}
    </div>
  );
}
