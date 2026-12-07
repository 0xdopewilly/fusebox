"use client";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/i18n";
import { reduced } from "@/lib/gsap";
import { Glyph } from "./Pixel";
import "@/app/app/states.css";

/** The fuses the example wallet runs: real Fusebox fuse names, in a typical order. */
const FUSES = ["Daily Cap", "Payee Guard", "Breaker", "Repeat Guard"];

/**
 * A sample chat that plays itself, on a loop: a saved supplier gets paid, then a stranger is refused before anything
 * is signed. It's an illustration of the flow, clearly labelled as one; nothing here reads or sends anything.
 */
export default function AsstDemo() {
  const { t } = useLang();
  const [s, setS] = useState(0); // the scene: 0 empty … 11 the stranger refused
  const [typed, setTyped] = useState(0);
  const [lit, setLit] = useState(0); // fuses answered on the current proposal
  const [seen, setSeen] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const ask1 = t("pay Kano Cotton 2", "给 Kano Cotton 付 2");
  const ask2 = t("refund 5 to 0x9da6…a4b2, urgent", "退款 5 给 0x9da6…a4b2，加急");
  const typing = s === 1 ? ask1 : s === 7 ? ask2 : "";

  // play only while it's on screen
  useEffect(() => {
    const el = box.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.2 });
    io.observe(el); return () => io.disconnect();
  }, []);

  // reduced motion: the finished conversation, still
  useEffect(() => { if (reduced()) { setS(11); setLit(FUSES.length); } }, []);

  useEffect(() => {
    if (!seen || reduced()) return;
    let id: ReturnType<typeof setTimeout>;
    if (typing && typed < typing.length) { id = setTimeout(() => setTyped((n) => n + 1), 55); return () => clearTimeout(id); }
    if ((s === 4 || s === 9) && lit < FUSES.length) { id = setTimeout(() => setLit((n) => n + 1), 380); return () => clearTimeout(id); }
    // how long each scene holds before the next
    const hold = [700, 350, 900, 1000, 500, 1300, 1700, 350, 900, 1000, 500, 3200][s] ?? 1000;
    id = setTimeout(() => {
      if (s === 11) { setS(0); setTyped(0); setLit(0); return; }
      if (s === 3 || s === 8) setLit(0);
      if (s === 1 || s === 7) setTyped(0);
      setS(s + 1);
    }, hold);
    return () => clearTimeout(id);
  }, [s, typed, typing, lit, seen]);

  useEffect(() => { const l = log.current; if (l) l.scrollTo({ top: l.scrollHeight, behavior: reduced() ? "auto" : "smooth" }); }, [s, lit]);

  const pass = (k: number, stopAt: number[] = []) => {
    if (k >= lit) return <span key={k} className="st-fz wait">{FUSES[k]} · {t("checking", "检查中")}</span>;
    const no = stopAt.includes(k);
    return <span key={k} className={`st-fz ${no ? "no" : "ok"}`}>{FUSES[k]} · {no ? t("says no", "拒绝") : t("passes", "通过")}</span>;
  };
  const step1 = s >= 2, step2 = s >= 3, prop1 = s >= 4, pay1 = s >= 5, paid1 = s >= 6;
  const user2 = s >= 8, reply2 = s >= 9, prop2 = s >= 9, verdict2 = s >= 10 && lit >= FUSES.length;
  const fz1 = s === 4 ? lit : FUSES.length; // the first proposal keeps its answers once checked

  return (
    <div className="st-demo" ref={box} aria-label={t("Example chat with the assistant", "与助手的示例对话")}>
      <div className="st-demo-h m"><span><span className="lime">[{t("Example", "示例")}]</span> {t("a sample chat · nothing is sent", "示例对话 · 不会发送任何东西")}</span><span className="mute">{t("4 fuses", "4 个保险丝")}</span></div>
      <div className="st-demo-log" ref={log}>
        {s === 0 && <div className="st-demo-empty"><Glyph name="rob" size={22} /><span>{t("Tell me who to pay and how much.", "告诉我付给谁、付多少。")}</span></div>}
        {step1 && <div className="st-b user">{ask1}</div>}
        {s === 2 && <div className="st-b bot dots" aria-hidden="true"><i /><i /><i /></div>}
        {step2 && <div className="st-b bot">{t("Lining up 2 USD₮0 to Kano Cotton, your saved supplier. Asking your fuses…", "准备向你已保存的供应商 Kano Cotton 支付 2 USD₮0。正在询问你的保险丝…")}</div>}
        {prop1 && (
          <div className={`st-card${paid1 ? " ok" : ""}`}>
            <div className="st-card-h"><b>2.00 USD₮0</b><span className="m">{t("to Kano Cotton", "付给 Kano Cotton")}</span></div>
            <div className="st-fzs">{FUSES.map((_, k) => (k < fz1 ? <span key={k} className="st-fz ok">{FUSES[k]} · {t("passes", "通过")}</span> : <span key={k} className="st-fz wait">{FUSES[k]} · {t("checking", "检查中")}</span>))}</div>
            {pay1 && !paid1 && <button className="btn lime st-pay" tabIndex={-1}>{t("Pay as your agent", "以智能体身份付款")} <span className="k">→</span></button>}
            {paid1 && <p className="m st-paid"><Glyph name="approve" size={12} /> {t("Paid · every fuse said yes, on X Layer", "已付款 · 每个保险丝都说了“是”，在 X Layer 上")}</p>}
          </div>
        )}
        {user2 && <div className="st-b user">{ask2}</div>}
        {reply2 && <div className="st-b bot">{t("That address isn't one of your payees. Asking your fuses anyway…", "这个地址不是你的收款方。还是先问问你的保险丝…")}</div>}
        {prop2 && (
          <div className={`st-card${verdict2 ? " no" : ""}`}>
            <div className="st-card-h"><b>5.00 USD₮0</b><span className="m">{t("to 0x9da6…a4b2 · a stranger", "付给 0x9da6…a4b2 · 陌生地址")}</span></div>
            <div className="st-fzs">{FUSES.map((_, k) => (s === 9 ? pass(k, [1, 2]) : <span key={k} className={`st-fz ${k === 1 || k === 2 ? "no" : "ok"}`}>{FUSES[k]} · {k === 1 || k === 2 ? t("says no", "拒绝") : t("passes", "通过")}</span>))}</div>
            {verdict2 && <p className="m st-stop">{t("Your fuses would stop this, so there's nothing to sign, and nothing in this chat can change that.", "你的保险丝会拦截这笔付款，所以无需签名，聊天里说什么也改变不了。")}</p>}
          </div>
        )}
      </div>
      <div className="st-demo-in m" aria-hidden="true">
        <span className={typing ? "" : "mute"}>{typing ? typing.slice(0, typed) : t("Pay Kano Cotton 2", "给 Kano Cotton 付 2")}{typing && <i className="st-caret" />}</span>
        <span className="st-send">→</span>
      </div>
    </div>
  );
}
