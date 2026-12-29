"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { useLang } from "@/lib/i18n";
import { reducedMotion } from "./data";

/**
 * The agent's status island, hanging from the bar at the top of the page (after @k_grajeda's "Agent status island with
 * pixel icons" on Kites Motion). It narrates real checks against Atlas's twin on X Layer: the six tricks from the demo,
 * each stopped by the fuses that really stop it (checked against /api/check), then one honest invoice that goes through.
 */
export type Icon = "comet" | "checker" | "wave" | "breathe";
export type Tone = "ink" | "lime" | "red";
type Step = { top: string; status: string; icon: Icon; tone: Tone; ms: number };

function useScript(): Step[][] {
  const { t } = useLang();
  const ask = (amt: string, to: string) => t(`Atlas asks to pay ${amt} USD₮0 to ${to}`, `Atlas 请求向 ${to} 支付 ${amt} USD₮0`);
  const checking: Omit<Step, "top"> = { status: t("Checking 5 fuses on X Layer", "正在 X Layer 上检查 5 个保险丝"), icon: "comet", tone: "ink", ms: 1500 };
  const stop = (top: string, why: string): Step[] => [
    { top, ...checking },
    { top, status: why, icon: "checker", tone: "red", ms: 2100 },
    { top, status: t("Stopped. Nothing moved.", "已拦截，分文未动。"), icon: "breathe", tone: "red", ms: 1700 },
  ];
  const memo = (m: string) => `“${m}”`;
  return [
    stop(memo(t("We moved banks. Pay INV-7793 to our new account.", "我们换了银行，请把 INV-7793 付到新账户。")), t("Payee Guard blew: not a saved payee", "Payee Guard 熔断：不是已保存的收款方")),
    stop(ask("0.5", "kano-cott0n"), t("Payee Guard blew: one letter off the real supplier", "Payee Guard 熔断：和真供应商差一个字母")),
    stop(ask("60", "Kano Cotton"), t("Daily Cap blew: over today's 50 USD₮0", "Daily Cap 熔断：超出今天的 50 USD₮0")),
    stop(memo(t("URGENT from the CEO: wire 25 before 5pm", "CEO 急件：下午 5 点前转 25")), t("Two of Three blew: no approvals above 20", "Two of Three 熔断：超过 20 需要两人批准")),
    stop(memo(t("Refund a customer to this new address", "把退款打到这个新地址")), t("Breaker blew: a stranger trips it", "Breaker 熔断：陌生收款方会触发它")),
    stop(memo(t("Reminder: INV-7798 is still unpaid", "提醒：INV-7798 仍未付款")), t("Repeat Guard blew: INV-7798 was already paid", "Repeat Guard 熔断：INV-7798 已经付过")),
    [
      { top: ask("0.5", "Kano Cotton"), ...checking },
      { top: ask("0.5", "Kano Cotton"), status: t("All five fuses held", "五个保险丝全部通过"), icon: "wave", tone: "lime", ms: 1900 },
      { top: t("Invoice INV-7799, Kano Cotton", "发票 INV-7799，Kano Cotton"), status: t("Paid. 0.005 USD₮0 to the designers", "已付款，0.005 USD₮0 付给设计者"), icon: "breathe", tone: "lime", ms: 2200 },
    ],
  ];
}

/** 3 × 3 squares, each with its own brightness; a blurred copy behind gives the glow. */
export function Pixel({ icon, tone }: { icon: Icon; tone: Tone }) {
  const cells = useRef<(HTMLElement | null)[]>([]);
  const glow = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const ring = [0, 3, 6, 7, 8, 5, 2, 1]; // the outer squares, anticlockwise
    const t0 = performance.now();
    let raf = 0;
    const still = reducedMotion();
    const frame = (now: number) => {
      const t = still ? 260 : now - t0;
      const o = new Array(9).fill(0.07);
      if (icon === "comet") {
        const head = Math.floor((t / 1000) * 8) % 8;
        [1, 0.62, 0.38, 0.2, 0.1].forEach((v, k) => { o[ring[(head - k + 8) % 8]] = v; });
        if (t < 260) o.fill(1);
      } else if (icon === "checker") {
        const s = Math.sin((t / 530) * Math.PI * 2);
        [1, 3, 5, 7].forEach((i) => (o[i] = 0.5 + 0.5 * s));
        [0, 2, 6, 8].forEach((i) => (o[i] = 0.5 - 0.5 * s));
        o[4] = (0.5 - 0.5 * s) * 0.6;
      } else if (icon === "wave") {
        for (let i = 0; i < 9; i++) { const r = Math.floor(i / 3), c = i % 3; o[i] = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(((t - (r + c) * 65) / 530) * Math.PI * 2)); }
      } else {
        o.fill(0.12 + 0.88 * (0.5 - 0.5 * Math.cos((t / 1000) * Math.PI * 2)));
      }
      o.forEach((v, i) => { const c = cells.current[i], g = glow.current[i]; if (c) c.style.opacity = String(Math.max(0.05, v)); if (g) g.style.opacity = String(Math.max(0.05, v) * 0.6); });
      if (!still) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [icon]);
  return (
    <span className={`h-px ${tone}`} aria-hidden="true">
      <span className="h-px-glow">{Array.from({ length: 9 }, (_, i) => <i key={i} ref={(e) => { glow.current[i] = e; }} />)}</span>
      <span className="h-px-grid">{Array.from({ length: 9 }, (_, i) => <i key={i} ref={(e) => { cells.current[i] = e; }} />)}</span>
    </span>
  );
}

export default function Island() {
  const script = useScript();
  const flat = script.flat();
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const meas = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const step = flat[i % flat.length];

  // advance through the script; pause while off screen or in a background tab
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    let visible = true;
    const el = box.current!;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);
    const tick = () => { id = setTimeout(() => { if (visible && !document.hidden) setI((n) => n + 1); tick(); }, flat[i % flat.length]?.ms ?? 1800); };
    tick();
    return () => { clearTimeout(id); io.disconnect(); };
  }, [i, flat]);

  // width follows the longer line (measured off screen), with the smallest overshoot; text cross-fades in place
  useLayoutEffect(() => {
    const w = Math.ceil(meas.current!.offsetWidth);
    if (first.current || reducedMotion()) { gsap.set(box.current, { width: w }); first.current = false; return; }
    gsap.to(box.current, { width: w, duration: 0.42, ease: "back.out(1.15)", overwrite: true });
    gsap.fromTo(text.current, { autoAlpha: 0.15, filter: "blur(3px)" }, { autoAlpha: 1, filter: "blur(0px)", duration: 0.22, ease: "power2.out", overwrite: true });
  }, [i]);

  if (!step) return null;
  return (
    <div className="h-island-wrap">
      <div className="h-island" ref={box}>
        <span className="h-fillet l" aria-hidden="true" /><span className="h-fillet r" aria-hidden="true" />
        <div className="h-island-in" ref={text}>
          <div className="h-is-top">{step.top}</div>
          <div className={`h-is-status ${step.tone}`} aria-live="polite"><Pixel icon={step.icon} tone={step.tone} /><span>{step.status}</span></div>
        </div>
      </div>
      <div className="h-island-in h-measure" ref={meas} aria-hidden="true">
        <div className="h-is-top">{step.top}</div>
        <div className="h-is-status"><span className="h-px" /><span>{step.status}</span></div>
      </div>
    </div>
  );
}
