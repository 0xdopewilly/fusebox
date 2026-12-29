"use client";
import { useEffect, useRef } from "react";

/**
 * A glowing processing state (after @gabriell_lab's transfer modal on Kites Motion). While the work runs, soft blobs of
 * light rise from the card's bottom edge and lean left and right on slow sine waves, with specks twinkling in the
 * lowest band; the card's content is blurred to ghosts under it (CSS, `.veiled`). When the answer lands, the glow
 * swells, lets go of the bottom and travels up and out through the top, and the content sharpens behind it. Fusebox
 * colours: lime light while money is in question, red on the way out when a fuse blew. Canvas, clipped to the card.
 */
type Tone = "lime" | "red";
const PAL: Record<Tone, string[]> = {
  // halo, wide body, right tower, left tower, low hot core
  lime: ["#e9ffc4", "#bbfe2f", "#7fcf00", "#e2ff63", "#f7ffe8"],
  red: ["#ffd9cf", "#ff5232", "#e2290f", "#ff8a5c", "#fff1ec"],
};
// [x centre 0-1, height share of the card, width share, drift px, period s, phase]
const BLOBS: [number, number, number, number, number, number][] = [
  [0.5, 0.8, 1.3, 30, 6.5, 0], [0.5, 0.56, 1.05, 50, 5.2, 1.2], [0.82, 0.7, 0.5, 70, 4.4, 2.1], [0.28, 0.56, 0.55, 60, 5.8, 3.4], [0.5, 0.24, 0.8, 40, 4.0, 0.7],
];

export default function GlowVeil({ phase, tone = "lime" }: { phase: "off" | "on" | "out"; tone?: Tone }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = useRef({ phase, tone, onAt: 0, outAt: 0, kick: () => {} });
  useEffect(() => {
    const s = st.current, now = performance.now();
    if (phase === "on" && s.phase !== "on") s.onAt = now;
    if (phase === "out" && s.phase !== "out") s.outAt = now;
    s.phase = phase; s.tone = tone; s.kick();
  }, [phase, tone]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const specks = Array.from({ length: 150 }, () => ({ x: Math.random(), y: Math.random() * 130, r: 0.6 + Math.random() * 0.8, f: 1 + Math.random() * 3, o: Math.random() * 6 }));
    let raf = 0, W = 0, H = 0;
    const size = () => {
      const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(size); ro.observe(cv); size();
    const frame = (now: number) => {
      raf = 0;
      const s = st.current;
      ctx.clearRect(0, 0, W, H);
      if (s.phase === "off" || still || document.hidden) return;
      raf = requestAnimationFrame(frame);
      const t = now / 1000;
      const rise = Math.min(1, Math.max(0, (now - s.onAt - 150) / 850));
      const ease = 1 - Math.pow(1 - rise, 3);
      const out = s.phase === "out" ? Math.min(1, (now - s.outAt) / 650) : 0;
      if (out >= 1) { cancelAnimationFrame(raf); raf = 0; return; }
      const oe = out * out * (3 - 2 * out);
      const lift = -oe * (H + 260), stretch = 1 + 0.6 * oe, fade = out > 0.7 ? 1 - (out - 0.7) / 0.3 : 1;
      const pal = PAL[out > 0 ? s.tone : "lime"];
      ctx.globalCompositeOperation = "screen";
      BLOBS.forEach(([cx, hh, ww, drift, per, ph], i) => {
        const x = cx * W + Math.sin((t * 2 * Math.PI) / per + ph) * drift;
        const h = hh * H * (1 + 0.15 * Math.sin((t * 2 * Math.PI) / (per * 1.3) + ph * 2)) * ease * stretch * (out > 0 ? 1 + 0.35 * oe : 1);
        const w = ww * W * 0.6;
        const y = H + lift;
        if (h < 1) return;
        ctx.save();
        ctx.translate(x, y); ctx.scale(w / h, 1);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, h);
        const c = pal[i];
        g.addColorStop(0, c + "e6"); g.addColorStop(0.35, c + "99"); g.addColorStop(0.7, c + "33"); g.addColorStop(1, c + "00");
        ctx.globalAlpha = 0.74 * fade;
        ctx.fillStyle = g; ctx.fillRect(-h, -h, h * 2, h * 2);
        ctx.restore();
      });
      ctx.globalAlpha = fade * ease;
      ctx.fillStyle = "#fff";
      for (const p of specks) {
        const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * p.f + p.o));
        ctx.globalAlpha = a * fade * ease * 0.8;
        ctx.fillRect(p.x * W, H - p.y + lift, p.r, p.r);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    };
    st.current.kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    st.current.kick();
    const vis = () => st.current.kick();
    document.addEventListener("visibilitychange", vis);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener("visibilitychange", vis); st.current.kick = () => {}; };
  }, []);
  return <canvas ref={ref} className={`gv gv-${phase}`} aria-hidden="true" />;
}
