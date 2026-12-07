"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";
import { useBlock, short } from "@/lib/hooks";
import { useWallet } from "./WalletProvider";
import ConnectChoices from "./ConnectChoices";
import AccountCard from "./AccountCard";
import { Glyph, type GlyphName } from "./Pixel";
import { useLang } from "@/lib/i18n";
import { errZh } from "@/lib/errZh";

/** Phones only: a fuse strip in the thumb zone. Each section is a cartridge whose filament lights when you're on it;
 *  the fifth key opens the panel (wallet, every other page, network). Desktop keeps the top bar. */
const TABS = [["/app", "Home"], ["/app/try", "Try"], ["/app/studio", "Build"], ["/app/market", "Market"]] as const;
const TABS_ZH: Record<string, string> = { "/app": "首页", "/app/try": "试一试", "/app/studio": "设计", "/app/market": "市场" };
const GO: readonly [string, string, GlyphName][] = [
  ["/app/explorer", "Explorer", "find"],
  ["/app/assistant", "Assistant", "rob"],
  ["/app/mine", "My wallets", "mine"],
  ["/app/new", "Wire up a wallet", "new"],
  ["/app/approve", "Approvals", "approve"],
  ["/app/designers", "Sell a fuse", "coin"],
  ["/app/simulate", "Line simulator", "sim"],
  ["/app/rob", "Rob the agent", "rob"],
  ["/app/x402", "Pay per call", "x402"],
];
const GO_ZH: Record<string, string> = {
  "/app/explorer": "浏览器",
  "/app/assistant": "助手", "/app/mine": "我的钱包", "/app/new": "搭建一个钱包", "/app/approve": "审批",
  "/app/designers": "出售保险丝", "/app/simulate": "线路模拟器", "/app/rob": "打劫智能体", "/app/x402": "按次付费",
};
const MORE = [["/app/status", "Status"], ["/docs", "Docs"], ["/onchain", "DeWEB edition"], ["/", "Fusebox home"]] as const;
const MORE_ZH: Record<string, string> = { "/app/status": "状态", "/docs": "文档", "/onchain": "DeWEB 版", "/": "Fusebox 首页" };

export const openPanel = () => window.dispatchEvent(new Event("fusebox:panel"));

function Cartridge({ on }: { on: boolean }) {
  return (
    <svg width="34" height="16" viewBox="0 0 34 16" aria-hidden="true" className="cart">
      <rect x="0.5" y="2.5" width="6" height="11" className="cap" />
      <rect x="27.5" y="2.5" width="6" height="11" className="cap" />
      <rect x="6.5" y="4.5" width="21" height="7" className="glass" />
      <path d="M6.5 8h4l1.5-2.6 2.2 5.2 2.2-5.2 2.2 5.2 1.5-2.6h4.4" className={`fil${on ? " on" : ""}`} />
    </svg>
  );
}

export default function Dock() {
  const path = usePathname() || "/app";
  const { account, connecting, error } = useWallet();
  const { t, zh } = useLang();
  const block = useBlock();
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const active = (h: string) => (h === "/app" ? path === "/app" : path.startsWith(h) || (h === "/app/market" && path.startsWith("/app/fuse/")) || (h === "/app/try" && (path.startsWith("/app/simulate") || path.startsWith("/app/rob"))) || (h === "/app/studio" && path.startsWith("/app/designers")));

  const close = useCallback(() => {
    if (!sheet.current || reduced()) { setOpen(false); return; }
    gsap.to(sheet.current, { yPercent: 100, duration: 0.35, ease: "power3.in" });
    gsap.to(shade.current, { autoAlpha: 0, duration: 0.3, onComplete: () => setOpen(false) });
  }, []);
  useEffect(() => { const f = () => setOpen(true); window.addEventListener("fusebox:panel", f); return () => window.removeEventListener("fusebox:panel", f); }, []);
  // the counts on the tiles: wallets this account owns and approvals waiting on it, read each time the panel opens
  const [counts, setCounts] = useState<{ wallets?: number; waiting?: number }>({});
  useEffect(() => {
    if (!open || !account) { setCounts({}); return; }
    let live = true;
    fetch(`/api/fleet?owner=${account}`, { cache: "no-store" }).then((r) => r.json()).then((j) => { if (live && Array.isArray(j.wallets)) setCounts((c) => ({ ...c, wallets: j.wallets.length })); }).catch(() => {});
    fetch(`/api/approvals?approver=${account}`, { cache: "no-store" }).then((r) => r.json()).then((j) => { if (live && Array.isArray(j.open)) setCounts((c) => ({ ...c, waiting: j.open.length })); }).catch(() => {});
    return () => { live = false; };
  }, [open, account]);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add("panel-open");
    if (!reduced() && sheet.current) {
      gsap.fromTo(shade.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3 });
      gsap.fromTo(sheet.current, { yPercent: 100 }, { yPercent: 0, duration: 0.55, ease: "expo.out" });
      gsap.from(sheet.current.querySelectorAll(".kc-card, .kc-acts, .pl-acct, .pl-lbl, .pl-tile, .pl-more"), { y: 18, autoAlpha: 0, duration: 0.45, stagger: 0.035, delay: 0.12, ease: "power3.out" });
    }
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => { document.documentElement.classList.remove("panel-open"); window.removeEventListener("keydown", esc); };
  }, [open, close]);

  // drag the grab bar down to dismiss
  const drag = useRef<{ y: number; dy: number } | null>(null);
  const onDown = (e: React.PointerEvent) => { drag.current = { y: e.clientY, dy: 0 }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); };
  const onMove = (e: React.PointerEvent) => { if (!drag.current || !sheet.current) return; drag.current.dy = Math.max(0, e.clientY - drag.current.y); sheet.current.style.transform = `translateY(${drag.current.dy}px)`; };
  const onUp = () => { if (!drag.current || !sheet.current) return; const far = drag.current.dy > 90; drag.current = null; if (far) close(); else gsap.to(sheet.current, { y: 0, duration: 0.3, clearProps: "transform" }); };

  return (
    <>
      <nav className="dock m" aria-label={t("App sections", "应用分区")}>
        {TABS.map(([h, label]) => (
          <Link key={h} href={h} className={`dk${active(h) ? " on" : ""}`} aria-current={active(h) ? "page" : undefined}>
            <Cartridge on={active(h)} /><span>{zh ? TABS_ZH[h] ?? label : label}</span>
          </Link>
        ))}
        <button className={`dk more${open ? " on" : ""}`} onClick={() => (open ? close() : setOpen(true))} aria-expanded={open} aria-label={t("Open the panel", "打开面板")}>
          <svg width="34" height="16" viewBox="0 0 34 16" aria-hidden="true" className="cart"><rect x="10.5" y="1.5" width="13" height="13" className="glass" /><path d="M13 5.5h8M13 8h8M13 10.5h5" className="fil on" /></svg>
          <span>{account ? short(account).slice(0, 6) : t("Panel", "面板")}</span>
          {account && <i className="dot-on" />}
        </button>
      </nav>

      {open && (
        <div className="pl-shade" ref={shade} onClick={close}>
          <div className="pl-sheet" ref={sheet} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t("Fusebox panel", "Fusebox 面板")}>
            <div className="pl-grab" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}><i /></div>
            {account ? <AccountCard onGo={close} /> : (
              <>
                <div className="pl-head m"><span className="lime">{t("Fusebox panel", "Fusebox 面板")}</span><span className="mute"><span className="live" />{t(<>Block {block ? block.toLocaleString("en-US") : "…"} · chain 196</>, <>区块 {block ? block.toLocaleString("en-US") : "…"} · 链 196</>)}</span></div>
                <div className="pl-acct">
                  <div className="who"><span className="m mute">{connecting ? t("Connecting…", "连接中…") : t("Connect a wallet", "连接钱包")}</span><b>{t("To own wallets, approve and sell fuses", "用来拥有钱包、审批付款和出售保险丝")}</b></div>
                  <div className="wl"><ConnectChoices variant="sheet" cta="" /></div>
                </div>
              </>
            )}
            {error && <p className="m pl-err" role="alert">{zh ? errZh(error) : error}</p>}
            <div className="pl-lbl m"><span>{t("Go to", "前往")}</span><span>{String(GO.length).padStart(2, "0")}</span></div>
            <nav className="pl-grid" aria-label={t("Fusebox pages", "Fusebox 页面")}>
              {GO.map(([h, label, g]) => (
                <Link key={h} href={h} className={`pl-tile${path.startsWith(h) ? " on" : ""}`} aria-current={path.startsWith(h) ? "page" : undefined} onClick={close}>
                  <Glyph name={g} size={18} /><b>{zh ? GO_ZH[h] ?? label : label}</b>
                  {h === "/app/mine" && counts.wallets != null && <span className="cnt m">{counts.wallets}</span>}
                  {h === "/app/approve" && !!counts.waiting && <span className="cnt m lime">{t(`${counts.waiting} waiting`, `${counts.waiting} 待处理`)}</span>}
                </Link>
              ))}
            </nav>
            <div className="pl-more m">{MORE.map(([h, label]) => <Link key={h} href={h} onClick={close}>{zh ? MORE_ZH[h] ?? label : label}</Link>)}</div>
          </div>
        </div>
      )}
    </>
  );
}
