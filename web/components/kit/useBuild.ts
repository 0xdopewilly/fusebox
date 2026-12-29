"use client";
import { useLayoutEffect, type RefObject } from "react";
import { gsap } from "@/lib/gsap";

/**
 * A dashboard that builds itself (after @UiRahMan92 on Kites Motion). Every `[data-b="ms"]` group fades up 6 px at its
 * own time: a fast frame first (rails, headings), then real pauses before each card, then rows 70 ms apart. Space is
 * kept from the start, so nothing jumps. It plays once per visit (sessionStorage `key`); a click or a key shows
 * everything at once; with reduced motion the whole page fades in over 150 ms. The root is aria-busy until it's built.
 */
export function useBuild(ref: RefObject<HTMLElement | null>, key: string, ready = true) {
  useLayoutEffect(() => {
    const root = ref.current;
    // `ready`: wait until the copy that will stay on screen is mounted (after hydration)
    if (!ready || !root) return;
    const groups = [...root.querySelectorAll<HTMLElement>("[data-b]")];
    let played = false;
    try { played = sessionStorage.getItem(key) === "1"; sessionStorage.setItem(key, "1"); } catch {}
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (played || !groups.length) return;
    root.setAttribute("aria-busy", "true");
    if (still) {
      const tw = gsap.fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.15, ease: "none", onComplete: () => root.removeAttribute("aria-busy") });
      return () => { tw.kill(); };
    }
    gsap.set(groups, { autoAlpha: 0, y: 6 });
    const tl = gsap.timeline({ onComplete: () => root.removeAttribute("aria-busy") });
    for (const g of groups) tl.to(g, { autoAlpha: 1, y: 0, duration: 0.2, ease: "power2.out", clearProps: "transform,opacity,visibility" }, Number(g.dataset.b) / 1000);
    const skip = () => { tl.progress(1); off(); };
    const off = () => { window.removeEventListener("pointerdown", skip); window.removeEventListener("keydown", skip); };
    window.addEventListener("pointerdown", skip); window.addEventListener("keydown", skip);
    return () => { off(); tl.kill(); gsap.set(groups, { clearProps: "transform,opacity,visibility" }); root.removeAttribute("aria-busy"); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
}
