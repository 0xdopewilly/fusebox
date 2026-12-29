"use client";
import { useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";

/**
 * A line that changes every 3400 ms, word by word (the headline from @MarceloDesignX's "ASCII jellyfish behind an AI
 * prompt" on Kites Motion): the old words leave left to right 60 ms apart with up to 8 px of blur and 4 px up, a
 * short gap, then the new words arrive 65 ms apart from 8 px of blur and 6 px below, 220 ms each. Whole words, no
 * typing cursor. The last one or two words carry the lime tape. Pauses when hidden or when `paused`.
 */
export default function WordCycle({ lines, paused = false, every = 3400 }: { lines: string[]; paused?: boolean; every?: number }) {
  const [i, setI] = useState(0);
  const box = useRef<HTMLSpanElement>(null);
  const busy = useRef(false);
  useEffect(() => { setI(0); }, [lines.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (paused || reduced() || lines.length < 2) return;
    const id = window.setInterval(() => {
      if (document.hidden || busy.current || !box.current) return;
      busy.current = true;
      gsap.to(box.current.querySelectorAll(".wcy-w"), {
        autoAlpha: 0, filter: "blur(8px)", y: -4, duration: 0.15, stagger: 0.06, ease: "power1.in",
        onComplete: () => { setI((n) => (n + 1) % lines.length); },
      });
    }, every);
    return () => window.clearInterval(id);
  }, [paused, lines.length, every]);
  // new words come in after the 70 ms gap
  useEffect(() => {
    const el = box.current; if (!el) return;
    const w = el.querySelectorAll(".wcy-w");
    if (reduced()) { gsap.set(w, { autoAlpha: 1, filter: "none", y: 0 }); busy.current = false; return; }
    gsap.fromTo(w, { autoAlpha: 0, filter: "blur(8px)", y: 6 }, { autoAlpha: 1, filter: "blur(0px)", y: 0, duration: 0.22, stagger: 0.065, delay: 0.07, ease: "power2.out", onComplete: () => { busy.current = false; } });
  }, [i]);
  const words = (lines[i] ?? "").split(" ");
  const tail = words.length > 3 ? 2 : 1;
  return (
    <span className="wcy" ref={box} aria-live="off">
      {words.map((w, k) => <span key={`${i}-${k}`} className={`wcy-w${k >= words.length - tail ? " tl" : ""}`}>{w}{k < words.length - 1 ? " " : ""}</span>)}
    </span>
  );
}
