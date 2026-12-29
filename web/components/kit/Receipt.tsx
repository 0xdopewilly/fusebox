"use client";
import { useLayoutEffect, useRef } from "react";

/**
 * A thermal receipt that prints out of a slot (after @mehdi_made's "Thermal receipt that prints out of the screen" on
 * Kites Motion). The paper is complete from the start and hangs above the slot, end first; it feeds down in nine
 * jerks with uneven pauses (130 ms each, ease-out quad, 90 to 160 ms still between), the slot shakes half a pixel on
 * every jerk, and a short shadow at the slot makes it come out of the depth. Tearing it off drops it, faster and
 * faster, turning 3.5°. With reduced motion it fades in finished.
 */
export default function Receipt({ children, onTorn, tear }: { children: React.ReactNode; onTorn?: () => void; tear?: string }) {
  const clip = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const c = clip.current, p = paper.current, s = slot.current;
    if (!c || !p || !s) return;
    const h = p.offsetHeight;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { c.style.height = `${h}px`; p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); return; }
    // the clip box grows with the paper so the page below makes room; the paper itself only translates
    const steps = [0.11, 0.22, 0.33, 0.43, 0.53, 0.64, 0.77, 0.89, 1];
    let at = 0, t = 0;
    const anims: Animation[] = [];
    c.style.height = "0px";
    p.style.transform = `translateY(${-h}px)`;
    steps.forEach((f, i) => {
      const wait = i ? 90 + (i % 3) * 35 : 180;
      t += wait;
      const from = at, to = f * h, delay = t;
      anims.push(p.animate([{ transform: `translateY(${from - h}px)` }, { transform: `translateY(${to - h}px)` }], { duration: 130, delay, easing: "cubic-bezier(0.5, 1, 0.89, 1)", fill: "forwards" }));
      anims.push(c.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 130, delay, easing: "cubic-bezier(0.5, 1, 0.89, 1)", fill: "forwards" }));
      anims.push(s.animate([{ transform: "translateY(0)" }, { transform: "translateY(0.5px)" }, { transform: "translateY(0)" }], { duration: 120, delay }));
      at = to; t += 130;
    });
    const done = setTimeout(() => { anims.forEach((a) => { try { a.commitStyles(); } catch { /* detached */ } a.cancel(); }); c.style.height = "auto"; p.style.transform = "none"; }, t + 40);
    return () => { clearTimeout(done); anims.forEach((a) => a.cancel()); };
  }, []);
  const off = () => {
    const p = paper.current, c = clip.current;
    if (!p || !c) { onTorn?.(); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { onTorn?.(); return; }
    c.style.overflow = "visible";
    const a = p.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(420px) rotate(3.5deg)", opacity: 0 }], { duration: 380, easing: "cubic-bezier(0.55, 0, 1, 0.45)", fill: "forwards" });
    a.onfinish = () => onTorn?.();
  };
  return (
    <div className="rcp">
      <div className="rcp-slot" ref={slot}><i /></div>
      <div className="rcp-clip" ref={clip}>
        <div className="rcp-paper" ref={paper}>{children}{onTorn && <button type="button" className="rcp-tear" onClick={off}>{tear ?? "Tear it off"}</button>}</div>
      </div>
    </div>
  );
}
