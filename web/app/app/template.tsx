"use client";
import { useRef } from "react";
import { gsap, useGSAP, reduced, ScrollTrigger } from "@/lib/gsap";

/** Sections that rise into place as they scroll in (only the ones that start below the fold). */
const REVEAL = [
  ".page > section:not(.try-head):not(.w-hero)", ".page .linepanel", ".page .blockhead", ".page .spend-card", ".page .door",
  ".page .stats", ".page .need", ".page .mk-row", ".page table", ".page .xp-row", ".page .proof",
].join(", ");

/**
 * Runs on every navigation inside the app: a lime wire wipes under the bar, the grid draws down, the headline rises
 * out of a mask and its [bracketed] word powers on with a flicker, the header's wire carries one pulse,
 * the rest of the head assembles, and everything below the fold rises in as it scrolls into view.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    const el = ref.current!;
    if (reduced()) return;
    const wipe = document.querySelector(".wipe");
    gsap.timeline().fromTo(wipe, { scaleX: 0, transformOrigin: "left", autoAlpha: 1 }, { scaleX: 1, duration: 0.5, ease: "wire" })
      .to(wipe, { scaleX: 0, transformOrigin: "right", duration: 0.5, ease: "wire" });
    gsap.from(el.querySelectorAll(".page .grid i"), { scaleY: 0, transformOrigin: "top", duration: 1.1, stagger: 0.05, ease: "wire" });

    // the headline rises out of its own mask (no DOM splitting: React keeps owning the text, so switching language
    // mid-animation is safe), then the bracketed word flickers on like a lamp
    const h1 = el.querySelector<HTMLElement>(".try-head h1.disp");
    if (h1) {
      h1.removeAttribute("data-a");
      gsap.fromTo(h1, { clipPath: "inset(0% 0% 100% 0%)", y: 70 }, { clipPath: "inset(-10% -5% -20% -5%)", y: 0, duration: 1.1, ease: "expo.out", delay: 0.05, clearProps: "clipPath,transform" });
      const hot = h1.querySelectorAll(".lime, .red");
      if (hot.length) gsap.fromTo(hot, { opacity: 0.12 }, { keyframes: [{ opacity: 1, duration: 0.05 }, { opacity: 0.2, duration: 0.07 }, { opacity: 1, duration: 0.05 }, { opacity: 0.5, duration: 0.05 }, { opacity: 1, duration: 0.14 }], delay: 0.55, ease: "none", clearProps: "opacity" });
    }
    gsap.from(el.querySelectorAll("[data-a]"), { y: 28, autoAlpha: 0, duration: 0.9, stagger: 0.07, ease: "snap", delay: 0.18 });
    el.querySelector(".try-head")?.classList.add("pulse-once");

    // below the fold: rise in on scroll, a few at a time
    const cand = [...el.querySelectorAll<HTMLElement>(REVEAL)].filter((x) => !x.closest("[data-a]") && x.getBoundingClientRect().top > window.innerHeight * 0.92);
    const below = cand.filter((x) => !cand.some((y) => y !== x && y.contains(x))); // outermost only: no double fades
    if (below.length) {
      gsap.set(below, { y: 34, autoAlpha: 0 });
      ScrollTrigger.batch(below, { start: "top 94%", once: true, onEnter: (b) => gsap.to(b, { y: 0, autoAlpha: 1, duration: 0.85, stagger: 0.07, ease: "snap", overwrite: true }) });
    }
    // pages that fill in from X Layer grow after this runs: keep the scroll triggers' positions true
    let t = 0;
    const ro = new ResizeObserver(() => { window.clearTimeout(t); t = window.setTimeout(() => ScrollTrigger.refresh(), 200); });
    ro.observe(el);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  }, []);
  return <div ref={ref}>{children}</div>;
}
