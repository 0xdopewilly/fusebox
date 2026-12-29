"use client";
import { useEffect, useRef } from "react";
import { reduced } from "@/lib/gsap";

/**
 * Jellyfish made of letters drifting behind a prompt (after @MarceloDesignX's "ASCII jellyfish behind an AI prompt" on
 * Kites Motion), in Fusebox greys with lime glints. One fixed grid of 6.4 by 9.6 px cells; each frame fills a
 * brightness per cell and draws " .'`:;-to%SX8#@" by brightness, with a block behind each character at 28 percent.
 * Over 0.82 the cell turns round: a light block with a dark character, lime over 0.93 (the glints). Each jellyfish pumps (sin(1.9t + s)), rises
 * about 8 px a second, sways, and trails nine tentacles whose wave travels downwards. Noise of plus or minus 0.15
 * changes four times a second so the rim sparkles. 30 fps, stops offscreen or hidden; reduced motion draws one frame.
 */
const RAMP = " .'`:;-to%SX8#@";
const CW = 6.4, CH = 9.6;
// brand only: three greys and one near-white; lime appears only where a cell turns round
const TINT = ["#8f8f8a", "#b4b4ae", "#9d9d98", "#c9c9c4", "#a8a8a2"];

type Jelly = { x: number; y: number; r: number; s: number; c: string; vx: number };

export default function AsciiField({ count = 5, dim = false }: { count?: number; dim?: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const dimRef = useRef(dim);
  dimRef.current = dim;

  useEffect(() => {
    const c = cv.current; if (!c) return;
    const g = c.getContext("2d"); if (!g) return;
    let W = 0, H = 0, cols = 0, rows = 0, dpr = 1;
    let v = new Float32Array(0), noise = new Float32Array(0);
    const jel: Jelly[] = [];
    const seed = (i: number, below: boolean): Jelly => ({
      x: W * (0.12 + ((i * 0.23 + Math.random() * 0.12) % 0.8)), y: below ? H + 120 + Math.random() * 160 : H * (0.25 + Math.random() * 0.7),
      r: 48 + Math.random() * 28, s: Math.random() * 6.28, c: TINT[i % TINT.length], vx: (Math.random() - 0.5) * 4,
    });
    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = c.clientWidth; H = c.clientHeight;
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      cols = Math.ceil(W / CW); rows = Math.ceil(H / CH);
      v = new Float32Array(cols * rows); noise = new Float32Array(cols * rows);
      if (!jel.length) for (let i = 0; i < count; i++) jel.push(seed(i, false));
    };
    const add = (px: number, py: number, b: number, owner: number[], k: number) => {
      const cx = Math.floor(px / CW), cy = Math.floor(py / CH);
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return;
      const i = cy * cols + cx;
      if (b > v[i]) { v[i] = b; owner[i] = k; }
    };
    let owner: number[] = [];
    const frame = (t: number) => {
      v.fill(0); owner = new Array(cols * rows).fill(-1);
      jel.forEach((j, k) => {
        const p = Math.sin(t * 1.9 + j.s);
        const w = j.r * (1 - 0.09 * p), h = j.r * (1 + 0.12 * p);
        const x0 = j.x + Math.sin(t * 0.5 + j.s) * 10, y0 = j.y;
        // bell: the upper half of an ellipse, plus a wavy skirt of 0.3h
        for (let yy = -h; yy <= 0.3 * h; yy += CH * 0.5) {
          const skirt = yy > 0;
          const half = skirt ? w * (1 - (yy / (0.3 * h)) * 0.12) : w * Math.sqrt(Math.max(0, 1 - (yy * yy) / (h * h)));
          for (let xx = -half; xx <= half; xx += CW * 0.5) {
            const edge = Math.abs(xx) / Math.max(1, half);
            if (skirt && yy > 0.3 * h * (0.75 + 0.25 * Math.sin(xx * 0.18 + t * 3))) continue;
            add(x0 + xx, y0 + yy, 0.77 - 0.35 * edge * edge, owner, k);
          }
        }
        // three inner arms: the brightest part
        for (let a = -1; a <= 1; a++) {
          const L = 1.5 * j.r;
          for (let d = 0; d < L; d += 2) {
            const f = d / L, wid = 9 * (1 - f);
            const sway = Math.sin(1.5 * t - 0.03 * d + a + j.s) * 8 * f;
            for (let q = -wid; q <= wid; q += CW * 0.7) add(x0 + a * 8 + sway + q, y0 + 0.2 * h + d, 0.86 - 0.3 * f, owner, k);
          }
        }
        // nine tentacles from the rim; the wave travels downwards and the ends spread
        for (let n = 0; n < 9; n++) {
          const u = n / 4 - 1, L = j.r * (1.7 + ((n * 37) % 10) / 10);
          let px = x0 + u * w * 0.92, py = y0 + 0.28 * h;
          for (let d = 0; d < L; d += 2) {
            const f = d / L;
            const ang = Math.sin(1.5 * t - 0.028 * d + 0.7 * n + j.s) * 0.75 * f + 0.75 * u * Math.sin(2.2 * f) + 0.25 * Math.sin(0.5 * t + j.s);
            px += Math.sin(ang) * 2; py += Math.cos(ang) * 2;
            add(px, py, 0.34 - 0.21 * f, owner, k);
          }
        }
      });
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.font = "9px ui-monospace, 'IBM Plex Mono', monospace";
      g.textBaseline = "top";
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const i = cy * cols + cx;
        if (v[i] <= 0) continue;
        const b = Math.max(0, Math.min(1, v[i] + noise[i]));
        if (b < 0.08) continue;
        const ch = RAMP[Math.min(14, Math.floor(b * 15))];
        const x = cx * CW, y = cy * CH;
        if (b > 0.93) {
          g.fillStyle = "#bbfe2f"; g.globalAlpha = 0.9; g.fillRect(x + 0.4, y + 0.4, CW - 0.8, CH - 0.8);
          g.fillStyle = "#0c1400"; g.globalAlpha = 1; g.fillText(ch, x + 1, y + 0.5);
        } else if (b > 0.82) {
          g.fillStyle = "#e4e4de"; g.globalAlpha = 0.85; g.fillRect(x + 0.4, y + 0.4, CW - 0.8, CH - 0.8);
          g.fillStyle = "#0b0b0a"; g.globalAlpha = 1; g.fillText(ch, x + 1, y + 0.5);
        } else {
          const col = jel[owner[i]]?.c ?? "#9d9d98";
          g.fillStyle = col; g.globalAlpha = 0.28 * b; g.fillRect(x + 0.4, y + 0.4, CW - 0.8, CH - 0.8);
          g.globalAlpha = Math.min(1, 0.25 + b); g.fillText(ch, x + 1, y + 0.5);
        }
      }
      g.globalAlpha = 1;
    };
    const reseedNoise = () => { for (let i = 0; i < noise.length; i++) noise[i] = (Math.random() - 0.5) * 0.3; };

    size(); reseedNoise();
    const still = reduced();
    let raf = 0, on = false, last = performance.now(), t = 0, acc = 0, nAcc = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      acc += dt; nAcc += dt;
      if (acc >= 1 / 30) {
        t += acc;
        jel.forEach((j, k) => { j.y -= 8 * acc; j.x += j.vx * acc; if (j.y < -j.r * 4) jel[k] = seed(k, true); });
        if (nAcc > 0.25) { reseedNoise(); nAcc = 0; }
        frame(t); acc = 0;
      }
      if (on) raf = requestAnimationFrame(tick);
    };
    frame(0);
    const start = () => { if (on || still) return; on = true; last = performance.now(); raf = requestAnimationFrame(tick); };
    const stop = () => { on = false; cancelAnimationFrame(raf); };
    let seen = false;
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !document.hidden) start(); else stop(); });
    io.observe(c);
    const vis = () => (document.hidden || !seen ? stop() : start());
    document.addEventListener("visibilitychange", vis);
    const ro = new ResizeObserver(() => { size(); reseedNoise(); frame(t); });
    ro.observe(c);
    return () => { stop(); io.disconnect(); ro.disconnect(); document.removeEventListener("visibilitychange", vis); };
  }, [count]);

  return <canvas ref={cv} className={`af${dim ? " dim" : ""}`} aria-hidden="true" />;
}
