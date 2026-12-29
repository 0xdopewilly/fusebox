/**
 * The dither wave (after @_crisjav's "Dither wave that swaps card content" on Kites Motion). A band of light leaves a
 * point and sweeps over a set of cards; it's drawn as a grid of small dots, lit where the wave's strength beats an
 * ordered Bayer 8 × 8 threshold, so its edges break into fine patterns instead of a smooth fade. Each card shapes the
 * band its own way (chevrons, rings or bars), and the colour runs along the band: lime at the front (current arriving),
 * white at its brightest, red behind it (the fuse that blew). A card's content glitches just before the band reaches
 * it and is swapped under the brightest part; after the band has gone, a few dots twinkle on its border.
 */
const BAYER = (() => {
  const m = [[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]];
  return m.map((r) => r.map((v) => (v + 0.5) / 64));
})();

export type Pattern = "chevron" | "rings" | "bars";
export type WaveCard = { el: HTMLElement; pattern: Pattern; swap: () => void; glitch: () => void };

const CELL = 6; // px between dots
const DOT = 3; // dot size
const BAND = 165; // half-width of the band, px

/** lime → white → red, by where the dot sits in the band (-1 front, 0 brightest, 1 tail) */
function colour(s: number): string {
  if (s < 0) { const k = Math.min(1, -s); return `rgb(${Math.round(255 - k * 68)},${Math.round(255 - k * 1)},${Math.round(255 - k * 208)})`; }
  const k = Math.min(1, s); return `rgb(255,${Math.round(255 - k * 173)},${Math.round(255 - k * 205)})`;
}

export function runWave(canvas: HTMLCanvasElement, host: HTMLElement, cards: WaveCard[], origin: { x: number; y: number }, opts: { duration?: number } = {}) {
  const ctx = canvas.getContext("2d")!;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const hb = host.getBoundingClientRect();
  canvas.width = Math.round(hb.width * dpr); canvas.height = Math.round(hb.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ox = origin.x - hb.left, oy = origin.y - hb.top;
  const boxes = cards.map((c) => {
    const r = c.el.getBoundingClientRect();
    const b = { x: r.left - hb.left, y: r.top - hb.top, w: r.width, h: r.height };
    const corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => Math.hypot(x - ox, y - oy));
    const centre = Math.hypot(b.x + b.w / 2 - ox, b.y + b.h / 2 - oy);
    return { ...b, card: c, near: Math.min(...corners), far: Math.max(...corners), centre, glitched: false, swapped: false, sparkUntil: 0 };
  });
  const reach = Math.max(...boxes.map((b) => b.far)) + BAND * 2;
  const dur = opts.duration ?? Math.min(2200, Math.max(1100, reach * 1.05));
  const t0 = performance.now();
  let raf = 0, stopped = false;

  const frame = (now: number) => {
    if (stopped) return;
    const t = now - t0;
    // ease-out front: fast off the button, settling as it reaches the far cards
    const p = Math.min(1, t / dur);
    const r = (1 - Math.pow(1 - p, 1.6)) * reach - BAND;
    ctx.clearRect(0, 0, hb.width, hb.height);
    let live = false;
    for (const b of boxes) {
      if (!b.glitched && r > b.centre - BAND * 2.2) { b.glitched = true; b.card.glitch(); }
      if (!b.swapped && r >= b.centre) { b.swapped = true; b.card.swap(); }
      if (r > b.far + BAND * 1.6 && !b.sparkUntil) b.sparkUntil = now + 500;
      if (b.sparkUntil && now < b.sparkUntil) {
        live = true;
        // a few dots twinkling on the border
        for (let k = 0; k < 14; k++) {
          const edge = Math.random() * 2 * (b.w + b.h);
          let x: number, y: number;
          if (edge < b.w) { x = b.x + edge; y = b.y; } else if (edge < b.w + b.h) { x = b.x + b.w; y = b.y + edge - b.w; }
          else if (edge < 2 * b.w + b.h) { x = b.x + edge - b.w - b.h; y = b.y + b.h; } else { x = b.x; y = b.y + edge - 2 * b.w - b.h; }
          ctx.globalAlpha = Math.random() * ((b.sparkUntil - now) / 500);
          ctx.fillStyle = k % 3 ? "#bbfe2f" : "#f2f2ee";
          ctx.fillRect(Math.round(x / CELL) * CELL - 1, Math.round(y / CELL) * CELL - 1, DOT, DOT);
        }
        ctx.globalAlpha = 1;
      }
      if (r < b.near - BAND * 1.4 || r > b.far + BAND * 1.4) { if (r < b.near) live = true; continue; }
      live = true;
      const x0 = Math.ceil(b.x / CELL) * CELL, y0 = Math.ceil(b.y / CELL) * CELL;
      for (let y = y0; y < b.y + b.h; y += CELL) {
        for (let x = x0; x < b.x + b.w; x += CELL) {
          const d = Math.hypot(x - ox, y - oy);
          const s = (d - r) / BAND; // < 0 ahead of the brightest part, > 0 behind it
          if (s < -1.3 || s > 1.6) continue;
          let v = Math.min(1, 1.35 * Math.exp(-s * s * (s < 0 ? 2.6 : 1.1)));
          const lx = x - b.x, ly = y - b.y;
          if (b.card.pattern === "chevron") v *= 0.55 + 0.45 * Math.sin((lx + Math.abs(ly - b.h / 2)) / 9);
          else if (b.card.pattern === "rings") v *= 0.55 + 0.45 * Math.sin(Math.hypot(lx - b.w / 2, ly - b.h * 1.05) / 7);
          else v *= 0.55 + 0.45 * Math.sin(ly / 5.5);
          const gx = (x / CELL) & 7, gy = (y / CELL) & 7;
          if (v <= BAYER[gy][gx]) continue;
          ctx.fillStyle = colour(s);
          ctx.fillRect(x - 1, y - 1, DOT, DOT);
        }
      }
    }
    if (t < dur || live) raf = requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, hb.width, hb.height);
  };
  raf = requestAnimationFrame(frame);
  return () => { stopped = true; cancelAnimationFrame(raf); ctx.clearRect(0, 0, hb.width, hb.height); boxes.forEach((b) => { if (!b.swapped) b.card.swap(); }); };
}
