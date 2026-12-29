"use client";
import { useLayoutEffect, useRef } from "react";

/**
 * Controls that morph into each other (after @keviduk on Kites Motion): one lime piece that changes shape. In a
 * segmented control it is the pill that slides and stretches onto the chosen option (spring: stiffness 400, damping
 * 32, about 0.34 s with a touch of overshoot); in a stepper the same piece is the number between − and +. Options keep
 * their own buttons and roles, so keyboards and screen readers work as before.
 */
export function Segmented<T extends string | number>({ value, options, onChange, label, role = "radiogroup" }: { value: T; options: { value: T; label: React.ReactNode; disabled?: boolean }[]; onChange: (v: T) => void; label: string; role?: "radiogroup" | "group" }) {
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    const r = root.current, p = pill.current;
    if (!r || !p) return;
    const place = () => {
      const on = r.querySelector<HTMLElement>("button[data-on='1']");
      if (!on) { p.style.opacity = "0"; return; }
      p.style.opacity = "1";
      p.style.width = `${on.offsetWidth}px`;
      p.style.transform = `translateX(${on.offsetLeft}px)`;
    };
    if (first.current) { p.style.transition = "none"; place(); void p.offsetWidth; p.style.transition = ""; first.current = false; } else place();
    const ro = new ResizeObserver(() => { p.style.transition = "none"; place(); void p.offsetWidth; p.style.transition = ""; });
    ro.observe(r);
    return () => ro.disconnect();
  }, [value, options.length]);
  return (
    <div className="mo-seg" ref={root} role={role} aria-label={label}>
      <span className="mo-pill" ref={pill} aria-hidden="true" />
      {options.map((o) => (
        <button key={String(o.value)} type="button" role={role === "radiogroup" ? "radio" : undefined} aria-checked={role === "radiogroup" ? o.value === value : undefined} aria-pressed={role === "group" ? o.value === value : undefined}
          data-on={o.value === value ? "1" : "0"} disabled={o.disabled} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Stepper({ value, min, max, onChange, label, unit }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string; unit?: (n: number) => string }) {
  const num = useRef<HTMLSpanElement>(null);
  const prev = useRef(value);
  useLayoutEffect(() => {
    const el = num.current;
    if (!el || prev.current === value) return;
    const up = value > prev.current;
    prev.current = value;
    el.animate([{ transform: `translateY(${up ? 60 : -60}%)`, opacity: 0, filter: "blur(3px)" }, { transform: "none", opacity: 1, filter: "blur(0)" }], { duration: 280, easing: "cubic-bezier(0.34, 1.3, 0.5, 1)" });
  }, [value]);
  return (
    <div className="mo-step" role="group" aria-label={label}>
      <button type="button" aria-label={`${label}: −1`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <output aria-live="polite"><span ref={num}>{value}</span>{unit ? <small>{unit(value)}</small> : null}</output>
      <button type="button" aria-label={`${label}: +1`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </div>
  );
}
