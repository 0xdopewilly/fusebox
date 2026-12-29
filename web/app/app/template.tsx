"use client";
import { useRef } from "react";
import { gsap, useGSAP, reduced, ScrollTrigger } from "@/lib/gsap";

/** Sections that rise into place as they scroll in (only the ones that start below the fold). */
const REVEAL = [
  ".page > section:not(.try-head):not(.w-hero)", ".page .linepanel", ".page .blockhead", ".page .spend-card", ".page .door",
  ".page .stats", ".page .need", ".page .mk-row", ".page table", ".page .xp-row", ".page .proof",
].join(", ");

/**
 * Runs on every navigation inside the app. The page comes in out of a blur (after @niazmorshed_'s "App-switcher tabs
 * with blurred page transition" on Kites Motion: 12 px of blur, 8 px down, sharp in 260 ms); the sidebar blurs the old
 * page out first (useLeave in SideNav). The headline drops in line by line from above (after @MengTo), the head
 * assembles, and everything below the fold rises in as it scrolls into view.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    const el = ref.current!;
    document.getElementById("main")?.classList.remove("leaving");
    if (reduced()) return;
    gsap.fromTo(el, { autoAlpha: 0, y: 8, filter: "blur(12px)" }, { autoAlpha: 1, y: 0, filter: "blur(0px)", duration: 0.26, ease: "cubic-bezier(0.22,1,0.36,1)", clearProps: "filter,transform,opacity,visibility" });

    const h1 = el.querySelector<HTMLElement>(".try-head h1.disp");
    if (h1) {
      h1.removeAttribute("data-a");
      gsap.fromTo(h1, { yPercent: -28, autoAlpha: 0, filter: "blur(10px)" }, { yPercent: 0, autoAlpha: 1, filter: "blur(0px)", duration: 0.75, ease: "snap", delay: 0.06, clearProps: "filter,transform" });
      const hot = h1.querySelectorAll(".hl");
      if (hot.length) gsap.fromTo(hot, { scaleX: 0.2, autoAlpha: 0 }, { scaleX: 1, autoAlpha: 1, transformOrigin: "left center", duration: 0.5, ease: "snap", delay: 0.4, clearProps: "transform" });
    }
    gsap.from(el.querySelectorAll("[data-a]"), { y: 16, autoAlpha: 0, duration: 0.6, stagger: 0.05, ease: "snap", delay: 0.12 });

    // below the fold: rise in on scroll, a few at a time
    const cand = [...el.querySelectorAll<HTMLElement>(REVEAL)].filter((x) => !x.closest("[data-a]") && x.getBoundingClientRect().top > window.innerHeight * 0.92);
    const below = cand.filter((x) => !cand.some((y) => y !== x && y.contains(x))); // outermost only: no double fades
    if (below.length) {
      gsap.set(below, { y: 16, autoAlpha: 0 });
      ScrollTrigger.batch(below, { start: "top 94%", once: true, onEnter: (b) => gsap.to(b, { y: 0, autoAlpha: 1, duration: 0.6, stagger: 0.05, ease: "snap", overwrite: true }) });
    }
    // pages that fill in from X Layer grow after this runs: keep the scroll triggers' positions true
    let t = 0;
    const ro = new ResizeObserver(() => { window.clearTimeout(t); t = window.setTimeout(() => ScrollTrigger.refresh(), 200); });
    ro.observe(el);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  }, []);
  return <div ref={ref}>{children}</div>;
}
