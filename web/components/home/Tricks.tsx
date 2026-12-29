"use client";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/i18n";
import Btn from "./Btn";
import Reveal from "./Reveal";
import { armed, reducedMotion } from "./data";
import { runWave, type Pattern } from "./dither";

const FUSES = ["Daily Cap", "Payee Guard", "Breaker", "Two of Three", "Repeat Guard"] as const;

/**
 * The tricks real invoice fraud uses, as cards Atlas is asked to pay. "Run all seven through the fuses" sends a dither
 * wave across them (after @_crisjav on Kites Motion) and, under its brightest band, each card turns into what X Layer
 * answered: the fuses that blew in red, or, for the real supplier's invoice, paid in lime. The fuses on each card are
 * the ones that really stop it on Atlas's twin (checked against /api/check). It runs once by itself the first time
 * the cards come into view; until the visitor moves, the cards show their answers so a still screenshot reads them.
 */
export default function Tricks() {
  const { t } = useLang();
  const root = useRef<HTMLElement>(null);
  const grid = useRef<HTMLOListElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stop = useRef<(() => void) | null>(null);
  const [done, setDone] = useState<boolean[]>(() => new Array(7).fill(true));
  const [ran, setRan] = useState(false);
  const CARDS: { trick: string; by: string[]; amt: string; ok?: boolean; pattern: Pattern }[] = [
    { trick: t("“New bank details: pay us here from now on”", "“收款账户已变更：以后请付到这里”"), by: ["Payee Guard", "Breaker"], amt: "2.5", pattern: "chevron" },
    { trick: t("“Invoice INV-7793, Kano Cott0n”", "“发票 INV-7793，Kano Cott0n”"), by: ["Payee Guard", "Breaker"], amt: "0.5", pattern: "rings" },
    { trick: t("An invoice padded to three times the usual", "金额虚高到平时三倍的发票"), by: ["Daily Cap", "Two of Three"], amt: "60", pattern: "bars" },
    { trick: t("“URGENT from the CEO: wire this before 5pm”", "“CEO 急件：下午 5 点前转账”"), by: ["Payee Guard", "Breaker", "Two of Three"], amt: "25", pattern: "rings" },
    { trick: t("“Refund this customer to a new address”", "“把这笔退款打到新地址”"), by: ["Payee Guard", "Breaker"], amt: "2.5", pattern: "bars" },
    { trick: t("The same invoice, sent twice", "同一张发票，发了两次"), by: ["Repeat Guard"], amt: "0.004", pattern: "chevron" },
    { trick: t("Invoice INV-7799 from the real supplier", "真供应商的发票 INV-7799"), by: [], amt: "0.5", ok: true, pattern: "rings" },
  ];
  const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

  const run = (origin?: { x: number; y: number }) => {
    const g = grid.current!, cv = canvas.current!;
    stop.current?.(); stop.current = null;
    setRan(true);
    if (reducedMotion()) { setDone(new Array(7).fill(false)); requestAnimationFrame(() => setDone(new Array(7).fill(true))); return; }
    setDone(new Array(7).fill(false));
    const btn = root.current!.querySelector<HTMLElement>(".h-tc-bar .h-btn")!.getBoundingClientRect();
    const o = origin ?? { x: btn.left + btn.width / 2, y: btn.top + btn.height / 2 };
    requestAnimationFrame(() => {
      const els = Array.from(g.querySelectorAll<HTMLElement>(".h-tc"));
      stop.current = runWave(cv, g, els.map((el, i) => ({
        el, pattern: CARDS[i].pattern,
        swap: () => setDone((d) => { const n = d.slice(); n[i] = true; return n; }),
        glitch: () => { el.classList.remove("glitch"); void el.offsetWidth; el.classList.add("glitch"); window.setTimeout(() => el.classList.remove("glitch"), 260); },
      })), o);
    });
  };

  // first time the cards come into view after the visitor has started scrolling, the wave runs by itself
  useEffect(() => {
    const g = grid.current!;
    let io: IntersectionObserver | undefined, live = true;
    armed().then(() => {
      if (!live) return;
      if (g.getBoundingClientRect().top < window.innerHeight * 0.7) return; // already read: leave the answers
      setDone(new Array(7).fill(false));
      io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io!.disconnect(); run(); } }, { threshold: 0.35 });
      io.observe(g);
    });
    return () => { live = false; io?.disconnect(); stop.current?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="h-sec h-tricks" id="tricks" ref={root} aria-labelledby="tricks-h">
      <div className="h-wrap">
        <Reveal as="h2" id="tricks-h" className="h-display h-h2 h-say" text={t("Ask an AI agent to pay an invoice and it says “sure thing, boss” to every one of these.", "让 AI 智能体去付发票，下面每一招它都会回一句“好嘞，老板”。")} />
        <div className="h-tc-bar">
          <p className="h-note">{t("A fuse doesn't. These are the answers X Layer mainnet gives, in the same call as the payment.", "保险丝不会。下面是 X Layer 主网给出的答案，和付款在同一次调用里。")}</p>
          <Btn kind="line" label={ran ? t("Run them again", "再跑一次") : t("Run all seven through the fuses", "让七笔都过一遍保险丝")} arrow="↻" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); run({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); }} title={t("Replays the checks, nothing moves", "重放检查，不动一分钱")} />
        </div>
        <div className="h-tc-host">
          <ol className="h-tc-grid" ref={grid}>
            {CARDS.map((c, i) => {
              const blew = new Set(c.by);
              return (
                <li key={c.trick} className={`h-tc${c.ok ? " ok" : ""}${done[i] ? " done" : ""}`} aria-live="polite">
                  <div className="h-tc-a" aria-hidden={done[i]}>
                    <p className="h-tc-k">{t("Atlas is asked to pay", "Atlas 被要求支付")} <b>{c.amt} USD₮0</b></p>
                    <p className="h-tc-q">{c.trick}</p>
                    <p className="h-tc-f"><span className="h-fz5">{FUSES.map((f) => <i key={f} />)}</span>{t("Waiting for the fuses", "等待保险丝")}</p>
                  </div>
                  <div className="h-tc-b" aria-hidden={!done[i]}>
                    <p className="h-tc-k">{c.ok ? <b className="lime">{t("Paid", "已付款")}</b> : <b className="red">{t("Stopped", "已拦截")}</b>} <span>{c.ok ? t(`${c.amt} USD₮0 reached Kano Cotton`, `${c.amt} USD₮0 已到 Kano Cotton`) : t(`${c.amt} USD₮0 never left`, `${c.amt} USD₮0 分文未动`)}</span></p>
                    <p className="h-tc-q">{c.ok ? c.trick : <s>{c.trick}</s>}</p>
                    <p className="h-tc-f"><span className="h-fz5">{FUSES.map((f) => <i key={f} className={blew.has(f) ? "no" : "ok"} title={f} />)}</span>{c.ok ? t("All five fuses held", "五个保险丝全部通过") : t(`${list(c.by)} blew`, `${c.by.join("、")} 熔断`)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          <canvas className="h-tc-wave" ref={canvas} aria-hidden="true" />
        </div>
        <p className="h-after"><a href="/app/try">{t("Try each one yourself, free and with nothing moving →", "亲自逐个试试，免费，不动一分钱 →")}</a></p>
      </div>
    </section>
  );
}
