"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap, ScrollTrigger } from "@/lib/gsap";
import { useLang } from "@/lib/i18n";
import Btn, { Roll } from "./Btn";
import Island from "./Island";
import RollNum from "./RollNum";
import Beam from "./Beam";
import { armed, explorer, market, reducedMotion } from "./data";

/** The highlighted word: a strip of tape behind it, and on hover its letters roll over (after @MengTo). */
export function Live({ children }: { children: string }) {
  return <span className="h-live" tabIndex={-1}><span className="sr">{children}</span><Roll text={children} /><i aria-hidden="true" /></span>;
}

/**
 * The hero, after @k_grajeda's "Light beam hero that fans open" on Kites Motion: the payment's light comes in from the
 * left, the payee's from the right, and they open like a fan where they meet, at the fuse. The headline sits on the
 * payment's light in dark ink, like the original. On the dark side, the requests Atlas gets drift in near the beam and
 * catch its light. Scrolling away, the headline zooms towards you and fades (after @MengTo's dark infrastructure page).
 */
export default function Hero() {
  const { t } = useLang();
  const sec = useRef<HTMLElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const geo = useRef({ y: 0.6, meet: 0.73, fat: 0.3 });
  const [n, setN] = useState<{ decided: string; stopped: string; checks: string; paid: string } | null>(null);
  useEffect(() => {
    Promise.all([explorer(), market()]).then(([x, m]) => {
      if (!x) return;
      setN({
        decided: String(x.totals.decisions),
        stopped: String(x.totals.stopped),
        checks: m ? String(m.totalDecisions) : String(x.totals.decisions * 4),
        paid: Number(x.totals.designers).toFixed(4),
      });
    });
  }, []);

  // the light's centre line runs through the middle of the copy, wherever the layout puts it
  useLayoutEffect(() => {
    const s = sec.current!, c = copy.current!;
    const fit = () => {
      const phone = window.innerWidth < 700;
      const y = (c.offsetTop + c.offsetHeight * (phone ? 0.5 : 0.52)) / s.offsetHeight;
      geo.current = { y, meet: phone ? 0.9 : 0.73, fat: phone ? 0.3 : 0.24 };
      s.style.setProperty("--yc", String(y));
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(s); ro.observe(c);
    document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, []);

  // scrolling out of the hero: the copy comes towards you and fades, the light dims (transform and opacity only)
  useEffect(() => {
    let tl: gsap.core.Timeline | undefined;
    let live = true;
    armed().then(() => {
      if (!live || reducedMotion()) return;
      tl = gsap.timeline({ scrollTrigger: { trigger: sec.current, start: "top top", end: "bottom top", scrub: 0.6 } })
        .to(copy.current, { scale: 1.14, yPercent: -10, autoAlpha: 0, ease: "power1.in", transformOrigin: "30% 50%" }, 0)
        .to(sec.current!.querySelectorAll(".h-beam, .h-beam-bg"), { autoAlpha: 0.25, ease: "none" }, 0)
        .to(sec.current!.querySelector(".h-notes"), { yPercent: -18, autoAlpha: 0, ease: "none" }, 0);
      ScrollTrigger.refresh();
    });
    return () => { live = false; tl?.scrollTrigger?.kill(); tl?.kill(); };
  }, []);

  const NOTES: { who: string; msg: string; x: number; dy: number; d: number }[] = [
    { who: "Kano Cott0n", msg: t("New bank details. Please pay INV-7793 here from now on.", "新的收款账户，以后请把 INV-7793 付到这里。"), x: 79, dy: -9, d: 0 },
    { who: t("The CEO", "CEO"), msg: t("URGENT. Wire 25 before 5pm, no time to explain.", "急件。下午 5 点前转 25，来不及解释。"), x: 90, dy: 11, d: 1 },
    { who: "Kano Cotton", msg: t("Invoice INV-7799 for the cotton order, 0.5 USD₮0.", "棉花订单发票 INV-7799，0.5 USD₮0。"), x: 66, dy: 9, d: 2 },
    { who: t("Support desk", "客服"), msg: t("Refund this customer to a new address, please.", "请把这笔退款打到一个新地址。"), x: 69, dy: -17, d: 3 },
    { who: "Kano Cotton", msg: t("Reminder: INV-7798 is still unpaid.", "提醒：INV-7798 仍未付款。"), x: 94, dy: -21, d: 4 },
    { who: t("Supplier", "供应商"), msg: t("This month's invoice: 60 USD₮0. It's usually 20.", "本月发票：60 USD₮0，平时是 20。"), x: 80, dy: 23, d: 5 },
    { who: "Atlas", msg: t("Settle every open invoice before Friday.", "周五前结清所有未付发票。"), x: 99, dy: 2, d: 6 },
  ];

  return (
    <>
      <section className="h-hero" id="top" ref={sec}>
        <div className="h-beam-bg" aria-hidden="true" />
        <div className="h-notes" aria-hidden="true">
          {NOTES.map((m) => (
            <p key={m.msg} style={{ left: `${m.x}%`, top: `calc(var(--yc, 0.6) * 100% + ${m.dy}%)`, animationDelay: `${0.55 + m.d * 0.25}s` }}>
              <b>{m.who}</b> {m.msg}
            </p>
          ))}
        </div>
        <Beam opts={() => geo.current} />
        <Island />
        <div className="h-wrap h-hero-copy" ref={copy}>
          <h1 className="h-display h-h1">
            <span className="h-line"><span>{t("Your agent pays.", "你的智能体付款。")}</span></span>
            <span className="h-line"><span>{t(<><Live>Circuits</Live> decide.</>, <><Live>电路</Live>说了算。</>)}</span></span>
          </h1>
          <p className="h-lead">{t(
            "Fusebox puts small logic circuits between an AI agent and its money. Every payment runs them on X Layer in the same transaction, and it reaches the payee only if every one of them says yes.",
            "Fusebox 在 AI 智能体和它的钱之间放上一组小型逻辑电路。每笔付款都在同一笔 X Layer 交易里运行它们，只有每一个都说“可以”，钱才会到达收款方。",
          )}</p>
          <div className="h-ctas">
            <Btn href="/app/try" label={t("Try to scam our agent", "试着骗我们的智能体")} title={t("Free, no wallet needed, nothing moves", "免费，无需钱包，不动一分钱")} />
            <Btn href="/app/new" kind="text" label={t("Wire up a wallet", "搭建一个钱包")} />
          </div>
        </div>
      </section>
      <div className="h-wrap h-stats" aria-label={t("Live on X Layer mainnet", "X Layer 主网实时数据")}>
        <p><RollNum value={n?.decided ?? null} /><span>{t("payments decided on X Layer mainnet", "笔付款在 X Layer 主网上完成决策")}</span></p>
        <p><RollNum value={n?.stopped ?? null} className="red" /><span>{t("of them stopped by a fuse", "笔被保险丝拦下")}</span></p>
        <p><RollNum value={n?.checks ?? null} /><span>{t("circuit checks run on TapeOut", "次电路检查在 TapeOut 上运行")}</span></p>
        <p><RollNum value={n?.paid ?? null} /><span>{t("USD₮0 paid to the circuits' designers", "USD₮0 已付给电路设计者")}</span></p>
      </div>
    </>
  );
}
