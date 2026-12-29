"use client";
import { useEffect, type RefObject } from "react";

/**
 * Buttons that light up before you click (after @JohnPhamous on Kites Motion). The pointer's speed and heading are
 * smoothed every frame and projected about 200 ms ahead; the `[data-predict]` button that point lands in (or is
 * heading for, within a short reach) gets `.pre` and starts to glow in its own colour before the pointer arrives. A
 * wrong guess fades out quickly in CSS. The list root gets `--pre-y`, the centre of the predicted button, so a marker
 * can slide to it, and `data-pre` with the button's `data-tone`. Only runs for a fine pointer; off with reduced motion.
 */
export function usePredict(ref: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !window.matchMedia("(pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let px = 0, py = 0, vx = 0, vy = 0, lt = 0, raf = 0, on: HTMLElement | null = null, active = false;
    const btns = () => [...root.querySelectorAll<HTMLElement>("[data-predict]")];
    const set = (b: HTMLElement | null) => {
      if (b === on) return;
      on?.classList.remove("pre");
      on = b;
      if (b) {
        b.classList.add("pre");
        const r = root.getBoundingClientRect(), br = b.getBoundingClientRect();
        root.style.setProperty("--pre-y", `${br.top - r.top + br.height / 2}px`);
        root.dataset.pre = b.dataset.tone ?? "on";
      } else delete root.dataset.pre;
    };
    const tick = () => {
      raf = 0;
      if (!active) return;
      // a pointer that has stopped has no heading: let the speed die away within ~120 ms
      const idle = performance.now() - lt;
      if (idle > 40) { const k = Math.exp(-(idle - 40) / 60); vx *= k; vy *= k; }
      // where the pointer will be in 200 ms, at most 180 px away
      let dx0 = vx * 200, dy0 = vy * 200;
      const len = Math.hypot(dx0, dy0);
      if (len > 180) { dx0 *= 180 / len; dy0 *= 180 / len; }
      const x = px + dx0, y = py + dy0;
      let best: HTMLElement | null = null, bd = Infinity;
      for (const b of btns()) {
        const br = b.getBoundingClientRect();
        if (b.matches(":disabled")) continue;
        const dy = y < br.top ? br.top - y : y > br.bottom ? y - br.bottom : 0;
        const dx = x < br.left ? br.left - x : x > br.right ? x - br.right : 0;
        const d = Math.hypot(dx, dy);
        if (d < bd) { bd = d; best = b; }
      }
      set(bd < 18 ? best : null);
      if (Math.hypot(vx, vy) > 0.01) raf = requestAnimationFrame(tick);
    };
    const move = (e: PointerEvent) => {
      const now = performance.now(), dt = Math.max(8, now - lt);
      if (lt) { const k = 0.35; vx = vx * (1 - k) + ((e.clientX - px) / dt) * k; vy = vy * (1 - k) + ((e.clientY - py) / dt) * k; }
      px = e.clientX; py = e.clientY; lt = now;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const host = root.parentElement ?? root;
    const enter = () => { active = true; };
    const leave = () => { active = false; vx = vy = 0; set(null); };
    host.addEventListener("pointermove", move); host.addEventListener("pointerenter", enter); host.addEventListener("pointerleave", leave);
    active = host.matches(":hover");
    return () => { cancelAnimationFrame(raf); host.removeEventListener("pointermove", move); host.removeEventListener("pointerenter", enter); host.removeEventListener("pointerleave", leave); set(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
