"use client";
import { gsap, reduced } from "@/lib/gsap";

/**
 * Hairline netlists that draw themselves (after @lucasmarkes__'s "Hairline isometric line drawings" on Kites Motion):
 * every wire of an SVG netlist traces itself stroke by stroke, column by column of logic depth, then the gates land.
 * Canvas netlists (read from TapeOut) sweep open left to right instead. Runs once, when the figure scrolls into view.
 */
export function drawWhenSeen(root: Element | null, delay = 0): () => void {
  if (!root) return () => {};
  const svgs = [...root.querySelectorAll<SVGSVGElement>("svg")].filter((s) => s.querySelector(".wire"));
  const canv = [...root.querySelectorAll<HTMLCanvasElement>("canvas")];
  if (reduced()) return () => {};
  const wires = svgs.flatMap((s) => [...s.querySelectorAll<SVGPathElement>(".wire")]);
  const gates = svgs.flatMap((s) => [...s.querySelectorAll<SVGElement>(".gate, .pin, .latch")]);
  wires.forEach((w) => { w.setAttribute("pathLength", "1"); w.style.strokeDasharray = "1"; w.style.strokeDashoffset = "1"; });
  gsap.set(gates, { opacity: 0 });
  gsap.set(canv, { clipPath: "inset(0 100% 0 0)" });
  const run = () => {
    const depth = (el: Element) => Number(el.getAttribute("data-depth") ?? el.closest("[data-depth]")?.getAttribute("data-depth") ?? 0);
    const max = Math.max(1, ...wires.map(depth));
    const span = 1.1;
    wires.forEach((w) => gsap.to(w, { strokeDashoffset: 0, duration: 0.55, ease: "power2.out", delay: delay + (depth(w) / max) * span }));
    gates.forEach((g) => gsap.to(g, { opacity: 1, duration: 0.2, delay: delay + 0.25 + (depth(g) / max) * span }));
    gsap.to(canv, { clipPath: "inset(0 0% 0 0)", duration: 1.3, ease: "power2.inOut", delay });
  };
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); run(); } }, { rootMargin: "0px 0px -10% 0px" });
  io.observe(root);
  return () => io.disconnect();
}
