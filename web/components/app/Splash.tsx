"use client";
import { useEffect, useRef, useState } from "react";
import { gsap, reduced } from "@/lib/gsap";
import { useLang } from "@/lib/i18n";

const KEY = "fx-splash";
const FUSES = [["Daily Cap", "#15"], ["Payee Guard", "#16"], ["Breaker", "#17"], ["Two of Three", "#18"], ["Repeat Guard", "#21"]] as const;
const FUSES_ZH: Record<string, string> = { "Daily Cap": "每日限额", "Payee Guard": "收款方守卫", Breaker: "熔断器", "Two of Three": "三选二", "Repeat Guard": "重复守卫" };
// the wire, in the SVG's own units: agent box, five cartridges, payee box
const W = 1000, CY = 60, FW = 104, X0 = 150, STEP = 142;
const fx = (i: number) => X0 + i * STEP;

/**
 * The app's boot screen, once per browser session, on phones and desktops: the grid draws, the wordmark rises, then
 * current runs from the agent through Fusebox's five fuses (each one lights as it holds), the gate count runs to 246
 * and the live X Layer block arrives. The screen then collapses into the lime wire, like a scope powering on, and
 * the page is there. A tap, click or key skips it. The markup is server-rendered (so there's no flash of the page
 * first); the root layout's head script hides it before paint when it has already played or for automated browsers
 * (?splash=1 forces it), and a CSS timer hides it even if the JS never runs.
 */
export default function Splash() {
  const { t, zh } = useLang();
  const root = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const [block, setBlock] = useState<number | null>(null);
  const [step, setStep] = useState(-1); // which fuse the current has reached; 5 = the payee

  useEffect(() => {
    const el = root.current;
    const skipped = document.documentElement.dataset.splash === "skip";
    if (!el || skipped) { setGone(true); return; }
    try { sessionStorage.setItem(KEY, "1"); } catch {}
    document.documentElement.classList.add("sp-on");
    fetch("/api/block", { cache: "no-store" }).then((r) => r.json()).then((j) => typeof j.block === "number" && setBlock(j.block)).catch(() => {});

    let done = false;
    const finish = () => {
      if (done) return; done = true;
      document.documentElement.classList.remove("sp-on");
      window.dispatchEvent(new Event("fusebox:splash-done"));
      setGone(true);
    };
    if (reduced()) { gsap.to(el, { autoAlpha: 0, duration: 0.3, delay: 0.5, onComplete: finish }); return; }

    el.classList.add("sp-go"); // the CSS hid everything until now (a boot line scans instead), so the first paint is never the finished frame
    const late = performance.now() > 2200; // a slow phone already watched the boot line: play it quicker
    const q = gsap.utils.selector(el);
    const count = { v: 0 };
    const gates = q(".sp-gates b")[0];
    const tl = gsap.timeline({ onComplete: finish, defaults: { ease: "power3.out" } }).timeScale(late ? 1.7 : 1);
    tl.fromTo(q(".sp-grid i"), { scaleY: 0 }, { scaleY: 1, transformOrigin: "top", duration: 0.6, stagger: 0.04, ease: "power2.inOut" }, 0)
      .fromTo(q(".sp-top > *, .sp-skip"), { y: -14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.45, stagger: 0.06 }, 0.05)
      .fromTo(q(".sp-word span"), { yPercent: 105 }, { yPercent: 0, duration: 0.9, stagger: 0.04, ease: "expo.out" }, 0.08)
      .fromTo(q(".sp-line"), { scaleX: 0 }, { scaleX: 1, transformOrigin: "left", duration: 0.45, ease: "power2.inOut" }, 0.2)
      .fromTo(q(".sp-node, .sp-cart"), { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.3, stagger: 0.04 }, 0.3)
      .fromTo(q(".sp-leg > div"), { autoAlpha: 0, x: -10 }, { autoAlpha: 1, x: 0, duration: 0.3, stagger: 0.04 }, 0.32)
      .fromTo(q(".sp-meta > *"), { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.35, stagger: 0.06 }, 0.42)
      .to(count, { v: 246, duration: 1.0, ease: "power1.inOut", onUpdate: () => { if (gates) gates.textContent = String(Math.round(count.v)); } }, 0.5);
    // the pulse travels the wire; each fuse lights as it passes
    const P0 = 0.56, DT = 0.17;
    tl.set(q(".sp-pulse"), { autoAlpha: 1 }, P0 - 0.02);
    FUSES.forEach((_, i) => {
      tl.to(q(".sp-pulse"), { attr: { x: fx(i) + FW / 2 - 5 }, duration: DT, ease: "power1.inOut" }, P0 + i * DT)
        .add(() => setStep(i), P0 + i * DT + DT * 0.8);
    });
    tl.to(q(".sp-pulse"), { attr: { x: W - 125 }, duration: DT, ease: "power1.in" }, P0 + 5 * DT)
      .add(() => setStep(5), P0 + 6 * DT)
      .to(q(".sp-pulse"), { scale: 3, autoAlpha: 0, transformOrigin: "center", duration: 0.22 }, ">-0.02")
      // power on: everything collapses into the wire, then the wire snaps out
      .to(q(".sp-body"), { clipPath: "inset(49.6% 0% 49.6% 0%)", duration: 0.38, ease: "power4.in" }, "+=0.22")
      .set(q(".sp-flash"), { autoAlpha: 1 }, ">-0.02")
      .to(q(".sp-flash"), { scaleX: 0, duration: 0.32, ease: "power3.in" }, ">")
      .to(el, { autoAlpha: 0, duration: 0.12 }, ">-0.08");

    const skip = () => { tl.progress(0.97); };
    el.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    return () => { tl.kill(); el.removeEventListener("pointerdown", skip); window.removeEventListener("keydown", skip); document.documentElement.classList.remove("sp-on"); };
  }, []);

  if (gone) return null;
  const word = "FUSEBOX".split("");
  const status = step < 0 ? t("Waking the line", "正在接通线路") : step < 5 ? `${t("Checking", "检查中")} · ${zh ? FUSES_ZH[FUSES[step][0]] : FUSES[step][0]}` : t("All five fuses hold · line live", "五个保险丝全部完好 · 线路已接通");
  return (
    <div className="splash" ref={root} role="presentation">
      <div className="sp-body">
        <div className="sp-grid" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
        <i className="sp-boot" aria-hidden="true" />
        <div className="sp-top m"><span><span className="lime">[Fusebox</span> / {t("app", "应用")}<span className="lime">]</span></span><span>{t("X Layer mainnet · chain 196", "X Layer 主网 · 链 196")}</span></div>
        <div className="sp-mid">
          <svg className="sp-wire" viewBox={`0 0 ${W} 150`} aria-hidden="true">
            <line className="sp-line" x1="110" y1={CY} x2={W - 110} y2={CY} />
            <g className="sp-node"><rect x="6" y={CY - 26} width="104" height="52" className={step >= 0 ? "lit" : ""} /><text x="20" y={CY - 3} className="sp-nt">AGENT</text><text x="20" y={CY + 15} className="sp-ns">{t("asks to pay", "请求付款")}</text></g>
            {FUSES.map(([name, id], i) => {
              const x = fx(i), on = step >= i;
              return (
                <g key={name} className={`sp-cart${on ? " on" : ""}`}>
                  <rect x={x} y={CY - 20} width="18" height="40" className="sp-cap" /><rect x={x + FW - 18} y={CY - 20} width="18" height="40" className="sp-cap" />
                  <rect x={x + 18} y={CY - 14} width={FW - 36} height="28" className="sp-glass" />
                  <path d={`M${x + 18} ${CY}h10l4-8 6 16 6-16 6 16 6-16 4 8h${FW - 36 - 10 - 42}`} className="sp-fil" />
                  <text x={x} y={CY + 46} className="sp-fn">{(zh ? FUSES_ZH[name] : name).toUpperCase()}</text>
                  <text x={x} y={CY + 64} className="sp-fs">{on ? t("HOLDS", "放行") : id}</text>
                </g>
              );
            })}
            <g className="sp-node"><rect x={W - 110} y={CY - 26} width="104" height="52" className={step >= 5 ? "lit" : ""} /><text x={W - 96} y={CY - 3} className="sp-nt">PAYEE</text><text x={W - 96} y={CY + 15} className="sp-ns">{step >= 5 ? t("paid", "已付款") : t("waiting", "等待中")}</text></g>
            <rect className="sp-pulse" x="105" y={CY - 5} width="10" height="10" />
          </svg>
          {/* phones: the wire stands upright down the screen, and each fuse is named beside its cartridge */}
          <div className="sp-leg" aria-hidden="true">
            <div className={`sp-lg-n${step >= 0 ? " on" : ""}`} style={{ ["--f" as string]: 0.058 }}><b>{t("Agent", "智能体")}</b><span className="m">{t("asks to pay", "请求付款")}</span></div>
            {FUSES.map(([name, id], i) => (
              <div key={name} className={step >= i ? "on" : ""} style={{ ["--f" as string]: (fx(i) + FW / 2) / W }}><b>{zh ? FUSES_ZH[name] : name}</b><span className="m">{step >= i ? t("Holds", "放行") : id}</span></div>
            ))}
            <div className={`sp-lg-n${step >= 5 ? " on" : ""}`} style={{ ["--f" as string]: (W - 58) / W }}><b>{t("Payee", "收款方")}</b><span className="m">{step >= 5 ? t("paid", "已付款") : t("waiting", "等待中")}</span></div>
          </div>
          <div className="sp-meta m">
            <span className={`sp-status${step >= 5 ? " ok" : ""}`}><i className="live" />{status}</span>
            <span className="sp-gates">{t("Gates", "逻辑门")} <b>0</b></span>
            <span>{t("Block", "区块")} <b>{block ? block.toLocaleString("en-US") : "…"}</b></span>
          </div>
        </div>
        <div className="sp-word disp" aria-hidden="true">{word.map((c, i) => <span key={i}>{c}</span>)}</div>
        <div className="sp-skip m">{t("Tap to skip", "点击跳过")}</div>
      </div>
      <i className="sp-flash" aria-hidden="true" />
    </div>
  );
}
