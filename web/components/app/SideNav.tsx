"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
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

const FUSES = 5;

/**
 * The desktop app's left rail: the live line (current running through five fuses, the X Layer block under it),
 * then every page grouped by what you came to do. A lime ink slides to the page you're on.
 */
export default function SideNav() {
  const path = usePathname() || "/app";
  const block = useBlock(4000);
  const { t, zh } = useLang();
  const nav = useRef<HTMLElement>(null);
  const own = navOwner(path);

  // the active row is lit by CSS (always right, even before JS); moving between pages, a lime ink slides from the
  // row you left to the row you opened, then hands over to it
  const last = useRef<{ y: number; h: number } | null>(null);
  useEffect(() => {
    const el = nav.current; if (!el) return;
    const ink = el.querySelector<HTMLElement>(".sn-ink")!;
    const on = el.querySelector<HTMLElement>("a.on");
    const to = on ? { y: on.offsetTop, h: on.offsetHeight } : null;
    const from = last.current; last.current = to;
    if (!to || !from || from.y === to.y || reduced()) return;
    gsap.killTweensOf(ink);
    gsap.fromTo(ink, { y: from.y, height: from.h, autoAlpha: 1 }, { y: to.y, height: to.h, duration: 0.5, ease: "snap", onComplete: () => { gsap.to(ink, { autoAlpha: 0, duration: 0.2 }); } });
  }, [own]);

  return (
    <aside className="sidenav" aria-label={t("App", "应用")}>
      <Link className="sn-logo" href="/" aria-label={t("Fusebox home", "Fusebox 首页")}><Logo /><span>FUSEBOX</span><em className="m">{t("app", "应用")}</em></Link>

      <div className="sn-live" aria-label={t("X Layer mainnet, live", "X Layer 主网，实时")}>
        <div className="sn-live-h m"><span><i className="live" />{t("X Layer mainnet", "X Layer 主网")}</span><span className="mute">196</span></div>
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
        <div className="sn-live-b m"><span className="mute">{t("Block", "区块")}</span><b>{block ? <Digits value={block.toLocaleString("en-US")} /> : "—"}</b></div>
      </div>

      <nav className="sn-nav" ref={nav}>
        <span className="sn-ink" aria-hidden="true" />
        <Link href="/app" className={`sn-home${own === "/app" ? " on" : ""}`} aria-current={own === "/app" ? "page" : undefined} title={t("Home", "首页")}>
          <Glyph name="home" size={14} color={own === "/app" ? "var(--lime)" : "currentColor"} /><span className="sn-t">{t("Home", "首页")}</span><span className="sn-k" aria-hidden="true">→</span>
        </Link>
        {NAV_GROUPS.map((g) => (
          <div className="sn-group" key={g.n}>
            <div className="sn-gh m"><span className="lime">[{g.n}]</span>{zh ? g.zh : g.en}</div>
            {g.items.map(([h, en, zhl, gl]) => (
              <Link key={h} href={h} className={own === h ? "on" : ""} aria-current={own === h ? "page" : undefined} title={zh ? zhl : en}>
                <Glyph name={gl} size={14} color={own === h ? "var(--lime)" : "currentColor"} /><span className="sn-t">{zh ? zhl : en}</span><span className="sn-k" aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <div className="sn-foot m">
        <a href="https://tapeout.net" target="_blank" rel="noreferrer">{t("Built on TapeOut ↗", "基于 TapeOut ↗")}</a>
        <Link href="/docs">{t("Docs ↗", "文档 ↗")}</Link>
        <a href="https://github.com/0xdopewilly/fusebox" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </aside>
  );
}
