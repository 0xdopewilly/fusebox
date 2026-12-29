"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";
import { Logo } from "@/components/landing/Header";

export type CardRow = { label: string; value: string };

/** "0x5c4a…" grouped in fours like a card number: 0x 5c4a 1d2e … */
const groups = (a: string) => (a.startsWith("0x") ? ["0x", ...(a.slice(2).match(/.{1,4}/g) ?? [])] : [a]);

/**
 * A Fusebox wallet as a card (after @RikinPatel13's "Dark corporate wallet with card reveal" on Kites Motion).
 * The eye turns the card over: rotateY 0 to 180 in 600 ms, cubic-bezier(.5,0,.2,1), lifting only 6 degrees in the
 * first 200 ms; the shine in the strip moves with the angle. On the back every hidden character is a dot, and a
 * four-dot window of lime light runs through them (650 ms a sweep, each row on its own clock). After at least
 * 1.2 s the characters appear left to right, one every 45 ms, lime for 80 ms, then white. Closing covers them at once.
 */
export default function WalletCard({ name, sub, wallet, rows, fuses = 0, blown = -1, copyLabel = "Copy", copiedLabel = "Copied", showLabel = "Show the full addresses", hideLabel = "Hide them" }: {
  name: string; sub: string; wallet: string; rows: CardRow[]; fuses?: number; blown?: number; copyLabel?: string; copiedLabel?: string; showLabel?: string; hideLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(0); // characters revealed (shared clock: each row reveals in step)
  const [copied, setCopied] = useState<number | null>(null);
  const inner = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const maxLen = Math.max(...rows.map((r) => r.value.length));

  const clear = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };

  const flip = useCallback(() => {
    const el = inner.current; if (!el) return;
    const next = !open;
    setOpen(next);
    clear();
    setShown(0); // never leave the full text on a turning card
    if (reduced()) {
      gsap.set(el, { rotateY: next ? 180 : 0 });
      card.current?.style.setProperty("--ang", next ? "180" : "0");
      if (next) setShown(maxLen);
      return;
    }
    gsap.killTweensOf(el);
    const upd = () => card.current?.style.setProperty("--ang", String(gsap.getProperty(el, "rotateY")));
    const tl = gsap.timeline({ onUpdate: upd });
    if (next) {
      tl.to(el, { rotateY: 6, duration: 0.2, ease: "power1.in" })
        .to(el, { rotateY: 180, duration: 0.4, ease: "power2.out" })
        .to(el, { keyframes: [{ scale: 0.94, duration: 0.3 }, { scale: 1, duration: 0.3 }], ease: "sine.inOut" }, 0);
      // the light runs for at least 1.2 s before anything is uncovered
      const start = 600 + 1200;
      for (let i = 1; i <= maxLen; i++) timers.current.push(window.setTimeout(() => setShown(i), start + i * 45));
    } else {
      tl.to(el, { rotateY: 0, duration: 0.5, ease: "power2.inOut" })
        .to(el, { keyframes: [{ scale: 0.95, duration: 0.25 }, { scale: 1, duration: 0.25 }], ease: "sine.inOut" }, 0);
    }
  }, [open, maxLen]);
  useEffect(() => () => clear(), []);

  // the running light: one rAF writes each dot's colour while the card is open and something is still covered
  useEffect(() => {
    if (!open || reduced()) return;
    const el = back.current; if (!el) return;
    let raf = 0; const t0 = performance.now();
    const tick = (now: number) => {
      el.querySelectorAll<HTMLElement>(".wc-v").forEach((row, r) => {
        const dots = row.querySelectorAll<HTMLElement>(".wc-dot");
        const n = dots.length + 4;
        const head = (((now - t0 + r * 210) / 650) * 14) % n;
        dots.forEach((d, i) => {
          const k = Math.max(0, Math.min(1, 1 - Math.abs(i - head) / 2.2));
          const s = k * k * (3 - 2 * k);
          d.style.setProperty("--k", s.toFixed(3));
        });
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const copy = (i: number, v: string) => { navigator.clipboard?.writeText(v); setCopied(i); window.setTimeout(() => setCopied((c) => (c === i ? null : c)), 1200); };
  const tail = wallet.slice(-4);

  return (
    <div className={`wc${open ? " open" : ""}`} ref={card}>
      <div className="wc-in" ref={inner}>
        <div className="wc-face wc-front" aria-hidden={open}>
          <div className="wc-top"><span className="wc-brand"><Logo />Fusebox</span><span className="wc-net">X Layer</span></div>
          {fuses > 0 && <Wire n={fuses} blown={blown} />}
          <div className="wc-name"><b>{name}</b><span>{sub}</span></div>
          <div className="wc-strip">
            <button className="wc-eye" onClick={flip} aria-label={showLabel} aria-expanded={open}><Eye /></button>
            <span className="wc-num">•••• •••• •••• {tail}</span>
          </div>
        </div>
        <div className="wc-face wc-back" ref={back} aria-hidden={!open}>
          <div className="wc-rows">
            {rows.map((r, ri) => {
              let c = 0;
              return (
                <div className="wc-row" key={r.label}>
                  <span className="wc-l">{r.label}<button className="wc-copy" onClick={() => copy(ri, r.value)} aria-label={`${copyLabel} ${r.label}`} tabIndex={open ? 0 : -1}>{copied === ri ? <Tick /> : <CopyI />}</button></span>
                  <span className="wc-v" aria-label={open && shown >= r.value.length ? r.value : undefined}>
                    {groups(r.value).map((g, gi) => (
                      <span className="wc-g" key={gi}>
                        {Array.from(g).map((ch) => {
                          const i = c++;
                          const vis = i < shown || (g === "0x");
                          return vis ? <span key={i} className={`wc-ch${i >= shown - 2 && i < shown && g !== "0x" ? " fresh" : ""}`}>{ch}</span> : <span key={i} className="wc-dot" />;
                        })}
                      </span>
                    ))}
                  </span>
                  {copied === ri && <span className="sr" role="status">{copiedLabel}</span>}
                </div>
              );
            })}
          </div>
          <div className="wc-strip">
            <button className="wc-eye" onClick={flip} aria-label={hideLabel} tabIndex={open ? 0 : -1}><Eye off /></button>
            <span className="wc-num">{tail}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The card's engraving: the agent's line with one box per fuse, and a lime pulse running through when they all hold. */
function Wire({ n, blown }: { n: number; blown: number }) {
  const W = 300, gap = W / (n + 1);
  return (
    <svg className="wc-wire" viewBox={`0 0 ${W} 24`} aria-hidden="true" preserveAspectRatio="none">
      <line x1="0" y1="12" x2={W} y2="12" />
      {Array.from({ length: n }, (_, i) => <rect key={i} className={i === blown ? "blown" : ""} x={gap * (i + 1) - 11} y="5" width="22" height="14" />)}
      {blown < 0 && <line className="wc-pulse" x1="0" y1="12" x2={W} y2="12" pathLength={100} />}
    </svg>
  );
}

const Eye = ({ off }: { off?: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M1.5 9s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5Z" /><circle cx="9" cy="9" r="2.2" />
    {off && <path d="M3 15 15 3" />}
  </svg>
);
const CopyI = () => <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="4.5" y="4.5" width="8" height="8" /><path d="M9.5 4.5v-3h-8v8h3" /></svg>;
const Tick = () => <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="var(--lime)" strokeWidth="1.8" aria-hidden="true"><path d="m2 7.5 3.2 3L12 3.5" /></svg>;
