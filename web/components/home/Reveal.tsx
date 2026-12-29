"use client";
import { useEffect, useRef } from "react";
import { gsap, ScrollTrigger } from "@/lib/gsap";
import { armed, reducedMotion } from "./data";

/**
 * Words that come out of a blur one after another as the paragraph scrolls in, scrubbed by the scroll itself (after
 * @createwithsang's "Text reveal on scroll presets" on Kites Motion, preset 001, blur reveal, with its 0.04 stagger).
 * Browsers with scroll-driven animations do it in CSS on a view timeline; the others get a GSAP scrub. Until the visitor
 * first moves, every word is sharp, so a still screenshot reads the whole sentence. Screen readers get the plain text.
 */
export default function Reveal({ text, className = "", as: Tag = "p", id }: { text: string; className?: string; as?: "p" | "h2"; id?: string }) {
  const ref = useRef<HTMLElement>(null);
  const words = /\s/.test(text) ? text.split(/(\s+)/) : Array.from(text);
  const n = words.filter((w) => w.trim()).length;
  useEffect(() => {
    const el = ref.current!;
    let st: ScrollTrigger | undefined, live = true;
    armed().then(() => {
      if (!live || reducedMotion()) return;
      if (CSS.supports("animation-timeline: view()")) { el.classList.add("go"); return; }
      const ws = el.querySelectorAll<HTMLElement>(".w");
      gsap.set(ws, { opacity: 0.08, filter: "blur(10px)" });
      const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: "top 88%", end: "bottom 45%", scrub: 0.4 } });
      tl.to(ws, { opacity: 1, filter: "blur(0px)", ease: "none", stagger: 0.04, duration: 0.3 });
      st = tl.scrollTrigger;
    });
    return () => { live = false; st?.kill(); };
  }, []);
  let k = 0;
  return (
    <Tag ref={ref as never} id={id} className={`h-rv ${className}`}>
      <span className="sr">{text}</span>
      <span aria-hidden="true">
        {words.map((w, i) => {
          if (!w.trim()) return w;
          const a = (k++ / Math.max(1, n)) * 26;
          return <span key={i} className="w" style={{ animationRange: `cover ${4 + a}% cover ${14 + a}%` }}>{w}</span>;
        })}
      </span>
    </Tag>
  );
}
