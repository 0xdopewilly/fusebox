"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { gsap } from "@/lib/gsap";
import Digits from "@/components/fx/Digits";
import { LangSwitch, useLang } from "@/lib/i18n";
import Btn from "./Btn";
import { reducedMotion } from "./data";

export function Mark() {
  return (
    <svg width="30" height="14" viewBox="0 0 30 14" aria-hidden="true">
      <rect x=".5" y="1.5" width="6" height="11" fill="var(--h-ink)" /><rect x="23.5" y="1.5" width="6" height="11" fill="var(--h-ink)" />
      <rect x="6.5" y="3.5" width="17" height="7" fill="none" stroke="var(--h-ink)" />
      <path d="M6.5 7h4.5l1.6-2.6 2 5.2 1.6-2.6h7.3" fill="none" stroke="var(--h-lime)" strokeWidth="1.4" />
    </svg>
  );
}

function useBlock() {
  const [block, setBlock] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const pull = () => fetch("/api/block", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (alive && typeof j.block === "number") setBlock(j.block); }).catch(() => {});
    pull();
    const id = setInterval(() => { if (!document.hidden) pull(); }, 4000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return block;
}

/** `away`: used on another page (docs), so the section links point back to the landing page. */
export default function Nav({ away = false }: { away?: boolean }) {
  const { t } = useLang();
  const block = useBlock();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const LINKS: [string, string][] = [[`${away ? "/" : ""}#how`, t("How it works", "工作原理")], [`${away ? "/" : ""}#fuses`, t("Fuses", "保险丝")], ["/app/explorer", t("Explorer", "浏览器")], ["/docs", t("Docs", "文档")]];

  // the bar tucks away while reading down and comes back on the way up
  useEffect(() => {
    let last = 0;
    const el = ref.current!;
    const on = () => {
      const y = window.scrollY;
      el.classList.toggle("tuck", y > 500 && y > last + 4);
      if (y < last - 4) el.classList.remove("tuck");
      el.classList.toggle("down", y > 24);
      last = y;
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <header className="h-nav" ref={ref}>
      <div className="h-nav-in">
        <a className="h-logo" href={away ? "/" : "#top"} aria-label={t("Fusebox, back to the top", "Fusebox，回到顶部")}><Mark />Fusebox</a>
        <p className="h-block">
          <span className="h-dot" aria-hidden="true" />
          {t("X Layer block", "X Layer 区块")} {block ? <Digits value={block.toLocaleString("en-US")} /> : <span>…</span>}
        </p>
        <nav aria-label={t("Site", "网站")}>
          {LINKS.map(([h, l]) => <a key={h} href={h} className="h-link">{l}</a>)}
          <LangSwitch className="h-lang" />
          <Btn href="/app" label={t("Open the app", "打开应用")} arrow="↗" />
          <button className="h-menu" type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-label={t("Open the menu", "打开菜单")}><i /><i /></button>
        </nav>
      </div>
      {open && <Menu links={LINKS} onClose={() => setOpen(false)} />}
    </header>
  );
}

function Menu({ links, onClose }: { links: [string, string][]; onClose: () => void }) {
  const { t } = useLang();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const lenis = (window as unknown as { __lenis?: { stop(): void; start(): void } }).__lenis;
    lenis?.stop();
    document.documentElement.style.overflow = "hidden";
    if (!reducedMotion()) {
      gsap.fromTo(root.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.22, ease: "power2.out" });
      gsap.fromTo(root.current!.querySelectorAll(".h-m-item"), { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.32, stagger: 0.04, ease: "power3.out", delay: 0.05 });
    }
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    root.current?.querySelector<HTMLElement>("a,button")?.focus();
    return () => { lenis?.start(); document.documentElement.style.overflow = ""; window.removeEventListener("keydown", esc); };
  }, [onClose]);
  const more: [string, string][] = [["/app/try", t("Try to scam our agent", "试着骗我们的智能体")], ["/app/market", t("Fuse market", "保险丝市场")], ["/app/studio", "Fuse Studio"], ["/onchain", t("The page, stored on X Layer", "存在 X Layer 上的页面")]];
  return createPortal(
    <div className="h-m home" ref={root} role="dialog" aria-modal="true" aria-label={t("Menu", "菜单")}>
      <div className="h-m-top"><span className="h-logo"><Mark />Fusebox</span><button type="button" className="h-m-x" onClick={onClose}>{t("Close", "关闭")}</button></div>
      <nav className="h-m-list">
        {[...links, ...more].map(([h, l]) => <a key={h} href={h} className="h-m-item" onClick={onClose}>{l}</a>)}
      </nav>
      <div className="h-m-foot"><LangSwitch /><Btn href="/app" label={t("Open the app", "打开应用")} arrow="↗" /></div>
    </div>,
    document.body,
  );
}
