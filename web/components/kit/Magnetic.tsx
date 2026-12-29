"use client";
import { useEffect, type RefObject } from "react";

/**
 * Bento grid with a magnetic hover highlight (after @jh3yy on Kites Motion). One panel sits under every tile's text and
 * glides to the tile under the pointer: 200 ms, cubic-bezier(.25,.1,.25,1), no overshoot, never jumping back mid-move.
 * On first entry it appears in place and fades in; leaving the grid fades it out where it is. Keyboard focus moves it
 * too. Tiles are `[data-tile]`, the panel is `.mg-panel`; the hovered tile gets `.mg-on` (its icon lights at once and
 * fades out slowly in CSS, the afterglow). Each tile's hover area reaches half the gap, so the panel never blinks.
 */
export function useMagnetic(ref: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const panel = grid.querySelector<HTMLElement>(":scope > .mg-panel");
    if (!panel) return;
    const tiles = [...grid.querySelectorAll<HTMLElement>("[data-tile]")];
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let shown = false;
    let current: HTMLElement | null = null;
    const place = (t: HTMLElement, glide: boolean) => {
      const g = grid.getBoundingClientRect(), r = t.getBoundingClientRect();
      panel.style.transition = glide && !still ? "transform 200ms cubic-bezier(.25,.1,.25,1), width 200ms cubic-bezier(.25,.1,.25,1), height 200ms cubic-bezier(.25,.1,.25,1), opacity 200ms" : "opacity 200ms";
      panel.style.width = `${r.width}px`; panel.style.height = `${r.height}px`;
      panel.style.transform = `translate(${r.left - g.left}px, ${r.top - g.top}px)`;
    };
    const enter = (t: HTMLElement) => {
      if (current === t) return;
      current?.classList.remove("mg-on");
      t.classList.add("mg-on");
      current = t;
      place(t, shown);
      if (!shown) { shown = true; void panel.offsetWidth; panel.style.opacity = "1"; }
    };
    const leave = () => {
      shown = false; current?.classList.remove("mg-on"); current = null;
      panel.style.transition = "opacity 200ms"; panel.style.opacity = "0";
    };
    const offs: (() => void)[] = [];
    tiles.forEach((t) => {
      const on = () => enter(t);
      t.addEventListener("pointerenter", on); t.addEventListener("focusin", on);
      offs.push(() => { t.removeEventListener("pointerenter", on); t.removeEventListener("focusin", on); });
    });
    const out = (e: Event) => { if (e.type === "focusout" && grid.contains((e as FocusEvent).relatedTarget as Node)) return; leave(); };
    grid.addEventListener("pointerleave", out); grid.addEventListener("focusout", out);
    const ro = new ResizeObserver(() => current && place(current, false));
    ro.observe(grid);
    return () => { offs.forEach((f) => f()); grid.removeEventListener("pointerleave", out); grid.removeEventListener("focusout", out); ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
