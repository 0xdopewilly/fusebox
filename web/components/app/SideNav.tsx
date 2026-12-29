"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";
import { useBlock } from "@/lib/hooks";
import Digits from "@/components/fx/Digits";
import { Logo } from "@/components/landing/Header";
import { Glyph, type GlyphName } from "./Pixel";
import { useLang } from "@/lib/i18n";

type Item = readonly [href: string, en: string, zh: string, g: GlyphName];
export const NAV_GROUPS: readonly { n: string; en: string; zh: string; items: readonly Item[] }[] = [
  { n: "01", en: "Play", zh: "体验", items: [["/app/try", "Try to scam it", "试着骗它", "target"], ["/app/rob", "Rob the agent", "打劫智能体", "rob"], ["/app/simulate", "Line simulator", "线路模拟器", "sim"]] },
  { n: "02", en: "Own", zh: "拥有", items: [["/app/mine", "My wallets", "我的钱包", "mine"], ["/app/new", "Wire up a wallet", "搭建钱包", "new"], ["/app/assistant", "Pay by chatting", "聊天付款", "chat"], ["/app/approve", "Approvals", "审批", "approve"]] },
  { n: "03", en: "Build", zh: "构建", items: [["/app/studio", "Fuse Studio", "Fuse Studio", "studio"], ["/app/market", "Fuse market", "保险丝市场", "market"], ["/app/designers", "Sell a fuse", "出售保险丝", "coin"]] },
  { n: "04", en: "Verify", zh: "核验", items: [["/app/explorer", "Explorer", "浏览器", "find"], ["/app/x402", "Pay per call", "按次付费", "x402"], ["/app/status", "Status", "运行状态", "status"]] },
];

/** Which sidebar row a path belongs to: pages without their own row light up their parent. */
export function navOwner(path: string): string | null {
  if (path === "/app") return "/app";
  if (path.startsWith("/app/fuse/")) return "/app/market";
  if (path.startsWith("/app/first")) return "/app/new";
  for (const g of NAV_GROUPS) for (const [h] of g.items) if (h !== "/app" && path.startsWith(h)) return h;
  return null;
}

/** The group and row a path sits under, for the top bar's breadcrumb. */
export function navCrumb(path: string) {
  const own = navOwner(path);
  for (const g of NAV_GROUPS) for (const it of g.items) if (it[0] === own) return { group: g, item: it };
  return null;
}


/** Leaving a page: its content blurs out first (after @niazmorshed_ on Kites Motion), then the next one comes in. */
export function useLeave() {
  const router = useRouter();
  const path = usePathname();
  return useCallback((e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || href === path || reduced()) return;
    const main = document.getElementById("main");
    if (!main) return;
    e.preventDefault();
    main.classList.add("leaving");
    window.setTimeout(() => router.push(href), 170);
  }, [router, path]);
}

const FUSES = 5;

function PanelIcon({ open }: { open: boolean }) {
  // the left part shows what a click will do: a wide strip folds to a thin one, and back
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <rect className="sn-tg-strip" x="1.5" y="2.5" width={open ? 4 : 2} height="11" fill="currentColor" />
    </svg>
  );
}

/**
 * The desktop app's sidebar (after @guerriero_se's "Sidebar that collapses into an icon rail" on Kites Motion). One
 * value moves: the width, 300 ms, fast start and a long soft landing. Icons never leave their column; labels sit at a
 * fixed left and the moving edge covers them, group names turn into thin lines. The live line (current through five
 * fuses, the X Layer block under it) sits on top. Cmd or Ctrl + B folds it; the choice is remembered.
 */
export default function SideNav() {
  const path = usePathname() || "/app";
  const block = useBlock(4000);
  const { t, zh } = useLang();
  const nav = useRef<HTMLElement>(null);
  const own = navOwner(path);
  const leave = useLeave();
  const [rail, setRail] = useState(false);

  useEffect(() => { setRail(document.documentElement.classList.contains("rail")); }, []);
  const toggle = useCallback(() => {
    const html = document.documentElement;
    const next = !html.classList.contains("rail");
    html.classList.add("rail-moving");
    html.classList.toggle("rail", next);
    setRail(next);
    try { localStorage.setItem("fb-rail", next ? "1" : "0"); } catch {}
    window.setTimeout(() => html.classList.remove("rail-moving"), 320);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") { e.preventDefault(); toggle(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [toggle]);

  // moving between pages, the selected square slides from the row you left to the row you opened
  const last = useRef<{ y: number; h: number } | null>(null);
  useEffect(() => {
    const el = nav.current; if (!el) return;
    const ink = el.querySelector<HTMLElement>(".sn-ink")!;
    const on = el.querySelector<HTMLElement>("a.on");
    const to = on ? { y: on.offsetTop, h: on.offsetHeight } : null;
    const from = last.current; last.current = to;
    if (!to || !from || from.y === to.y || reduced()) return;
    gsap.killTweensOf(ink);
    gsap.fromTo(ink, { y: from.y, height: from.h, autoAlpha: 1 }, { y: to.y, height: to.h, duration: 0.42, ease: "snap", onComplete: () => { gsap.set(ink, { autoAlpha: 0 }); } });
  }, [own]);

  const row = (h: string, label: string, g: GlyphName, extra = "") => (
    <Link key={h} href={h} onClick={(e) => leave(e, h)} className={`${extra}${own === h ? " on" : ""}`} aria-current={own === h ? "page" : undefined} data-tip={label}>
      <span className="sn-ic"><Glyph name={g} size={14} color={own === h ? "var(--lime)" : "currentColor"} /></span><span className="sn-t">{label}</span>
    </Link>
  );

  return (
    <aside className="sidenav" aria-label={t("App", "应用")}>
      <div className="sn-top">
        <Link className="sn-logo" href="/" aria-label={t("Fusebox home", "Fusebox 首页")}><Logo /><span>Fusebox</span></Link>
        <button className="sn-tg" onClick={toggle} aria-expanded={!rail} aria-label={rail ? t("Expand sidebar", "展开侧栏") : t("Collapse sidebar", "收起侧栏")} data-tip={rail ? t("Expand  ⌘B", "展开  ⌘B") : undefined}>
          <PanelIcon open={!rail} />
        </button>
      </div>

      <div className="sn-live" aria-label={t("X Layer mainnet, live", "X Layer 主网，实时")}>
        <div className="sn-live-h"><span><i className="live" />{t("X Layer mainnet", "X Layer 主网")}</span></div>
        <svg className="sn-wire" viewBox="0 0 216 30" aria-hidden="true">
          <line x1="2" y1="15" x2="214" y2="15" className="sn-w" />
          {Array.from({ length: FUSES }, (_, i) => {
            const x = 14 + i * 40;
            return (
              <g key={i} className="sn-f" style={{ ["--d" as string]: `${0.25 + i * 0.36}s` }}>
                <rect x={x} y="8" width="5" height="14" className="sn-cap" /><rect x={x + 23} y="8" width="5" height="14" className="sn-cap" />
                <rect x={x + 5} y="10" width="18" height="10" className="sn-glass" />
                <path d={`M${x + 5} 15h3l1.6-3.2 2.2 6.4 2.2-6.4 2.2 6.4 1.6-3.2h3.2`} className="sn-fil" />
              </g>
            );
          })}
          <rect x="0" y="13" width="4" height="4" className="sn-pulse" />
        </svg>
        <div className="sn-live-b"><span>{t("Block", "区块")}</span><b>{block ? <Digits value={block.toLocaleString("en-US")} /> : "–"}</b></div>
      </div>

      <nav className="sn-nav" ref={nav}>
        <span className="sn-ink" aria-hidden="true" />
        {row("/app", t("Home", "首页"), "home", "sn-home")}
        {NAV_GROUPS.map((g) => (
          <div className="sn-group" key={g.n}>
            <div className="sn-gh"><span>{zh ? g.zh : g.en}</span><i aria-hidden="true" /></div>
            {g.items.map(([h, en, zhl, gl]) => row(h, zh ? zhl : en, gl))}
          </div>
        ))}
      </nav>

      <div className="sn-foot">
        <a href="https://tapeout.net" target="_blank" rel="noreferrer">{t("TapeOut ↗", "TapeOut ↗")}</a>
        <Link href="/docs">{t("Docs", "文档")}</Link>
        <a href="https://github.com/0xdopewilly/fusebox" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </aside>
  );
}
