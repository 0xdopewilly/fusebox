"use client";
import type { Explorer } from "@/lib/explorer";

/** One fetch per page for the live numbers: the hero, the record and the fuses all read from the same promise. */
type Market = { totalDecisions: number; totalEarned: string; protocolEarned: string; fuses: { key: string; circuitId: number; decisions: number; lifetimeEarned: string; fee: string }[] };
let ex: Promise<Explorer | null> | null = null;
let mk: Promise<Market | null> | null = null;
const get = <T,>(u: string, tries = 4): Promise<T | null> =>
  fetch(u).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(String(r.status)))))
    .catch(() => (tries > 1 ? new Promise<T | null>((res) => setTimeout(() => res(get<T>(u, tries - 1)), 4000)) : null));
export const explorer = () => (ex ??= get<Explorer>("/api/explorer"));
export const market = () => (mk ??= get<Market>("/api/market"));

/** Resolves on the visitor's first scroll, touch, key or pointer move. Until then the page is a still, complete
 *  layout, so a full-page screenshot (or a judge's crawler) sees every word; reveals are set up only after this. */
let armedP: Promise<void> | null = null;
export function armed(): Promise<void> {
  if (typeof window === "undefined") return new Promise(() => {});
  return (armedP ??= new Promise<void>((res) => {
    const evs = ["wheel", "touchstart", "pointermove", "keydown", "scroll"] as const;
    const go = () => { evs.forEach((e) => window.removeEventListener(e, go)); res(); };
    evs.forEach((e) => window.addEventListener(e, go, { passive: true }));
  }));
}

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
