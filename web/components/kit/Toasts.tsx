"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import "./toasts.css";

/**
 * Toasts that stack and expand (after @pitus_'s "Agentic toasts that stack and expand" on Kites Motion). Each toast has
 * a tiny 3 × 3 pixel icon that animates its state. A new one slides up at the front and pushes the older ones into a
 * collapsed stack behind it (each step back: 6% smaller, 10 px higher, dimmer). Hovering or focusing the stack opens it
 * into a full list with a soft spring; leaving folds it back. Only transform and opacity move, so it stays at 60 fps,
 * and a new toast or a hover mid-move simply retargets. Reduced motion: positions change at once, toasts fade.
 *
 * Items are newest first. A toast can change in place (same id, new icon, tone or text): that's how a "checking"
 * toast turns into its answer.
 */
export type ToastIcon = "comet" | "checker" | "wave" | "breathe";
export type ToastTone = "ink" | "lime" | "red";
export type ToastItem = { id: string; icon: ToastIcon; tone: ToastTone; title: ReactNode; sub?: ReactNode; action?: { label: string; href?: string; onClick?: () => void } };

export function ToastPixel({ icon, tone }: { icon: ToastIcon; tone: ToastTone }) {
  const cells = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const ring = [0, 3, 6, 7, 8, 5, 2, 1];
    const t0 = performance.now();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const frame = (now: number) => {
      const t = still ? 260 : now - t0;
      const o = new Array(9).fill(0.1);
      if (icon === "comet") { const h = Math.floor((t / 1000) * 8) % 8; [1, 0.62, 0.38, 0.2, 0.1].forEach((v, k) => { o[ring[(h - k + 8) % 8]] = v; }); }
      else if (icon === "checker") { const s = Math.sin((t / 530) * Math.PI * 2); [1, 3, 5, 7].forEach((i) => (o[i] = 0.5 + 0.5 * s)); [0, 2, 6, 8].forEach((i) => (o[i] = 0.5 - 0.5 * s)); o[4] = 0.3; }
      else if (icon === "wave") { for (let i = 0; i < 9; i++) { const r = Math.floor(i / 3), c = i % 3; o[i] = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(((t - (r + c) * 65) / 530) * Math.PI * 2)); } }
      else o.fill(0.15 + 0.85 * (0.5 - 0.5 * Math.cos((t / 1000) * Math.PI * 2)));
      o.forEach((v, i) => { const c = cells.current[i]; if (c) c.style.opacity = String(Math.max(0.08, v)); });
      if (!still) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [icon]);
  return <span className={`kt-px ${tone}`} aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} ref={(e) => { cells.current[i] = e; }} />)}</span>;
}

export default function Toasts({ items, max = 6, open: forced, label, className = "", onDismiss }: {
  items: ToastItem[]; max?: number; open?: boolean; label?: string; className?: string; onDismiss?: (id: string) => void;
}) {
  const [hover, setHover] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const first = useRef(items[0]?.id);
  // the newest toast starts below its place and slides up on the next frame
  useEffect(() => {
    const id = items[0]?.id;
    if (!id || id === first.current) return;
    first.current = id;
    setFresh(id);
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setFresh(null)));
    return () => cancelAnimationFrame(r);
  }, [items]);
  const open = forced ?? hover;
  const shown = items.slice(0, max + 1);
  return (
    <div className={`kt ${open ? "open" : ""} ${className}`} style={{ ["--n" as string]: Math.min(items.length, max) }}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(true); }} onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setHover(false); }}
      onClick={(e) => { if ((e.nativeEvent as PointerEvent).pointerType !== "mouse" && !(e.target as HTMLElement).closest("a,button")) setHover((h) => !h); }}
      role="region" aria-label={label}>
      <ol className="kt-list" aria-live="polite">
        {shown.map((it, k) => (
          <li key={it.id} className={`kt-t tone-${it.tone}${fresh === it.id ? " enter" : ""}${k >= max ? " gone" : ""}`} style={{ ["--k" as string]: k }} aria-hidden={k >= max}>
            <ToastPixel icon={it.icon} tone={it.tone} />
            <span className="kt-tx"><b>{it.title}</b>{it.sub && <span>{it.sub}</span>}</span>
            {it.action && (it.action.href
              ? <a className="kt-act" href={it.action.href} tabIndex={open || k === 0 ? 0 : -1}>{it.action.label}</a>
              : <button type="button" className="kt-act" onClick={it.action.onClick} tabIndex={open || k === 0 ? 0 : -1}>{it.action.label}</button>)}
            {onDismiss && <button type="button" className="kt-x" aria-label="Dismiss" onClick={() => onDismiss(it.id)} tabIndex={open || k === 0 ? 0 : -1}>×</button>}
          </li>
        ))}
      </ol>
    </div>
  );
}
