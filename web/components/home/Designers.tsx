"use client";
import { useEffect, useRef } from "react";
import { gsap } from "@/lib/gsap";
import { useLang } from "@/lib/i18n";
import Reveal from "./Reveal";
import Btn from "./Btn";
import { Live } from "./Hero";
import { armed, reducedMotion } from "./data";

const FEES = [
  { name: "Daily Cap", fee: "0.001" },
  { name: "Payee Guard", fee: "0.001" },
  { name: "Breaker", fee: "0.0005" },
  { name: "Two of Three", fee: "0.002" },
  { name: "Repeat Guard", fee: "0.0005" },
];

/** Who it's for, how Fusebox earns, and Fuse Studio: a fuse is a product that pays whoever owns it. */
export default function Designers() {
  const { t } = useLang();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current!;
    let io: IntersectionObserver | undefined;
    armed().then(() => {
      const split = el.querySelector<HTMLElement>(".h-split-bar");
      if (!split || reducedMotion() || split.getBoundingClientRect().top < window.innerHeight * 0.85) return;
      // the fee arrives as current and splits: 90 to the circuit's owner, 10 to Fusebox
      gsap.set(split.querySelectorAll("i"), { scaleX: 0 });
      io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return; io!.disconnect();
        gsap.to(split.querySelectorAll("i"), { scaleX: 1, duration: 0.7, ease: "power3.inOut", stagger: 0.12 });
      }, { rootMargin: "0px 0px -25% 0px" });
      io.observe(split);
    });
    return () => io?.disconnect();
  }, []);
  const WHO = [
    { h: t("Teams with payment agents", "使用付款智能体的团队"), p: t("Invoice and payables agents, procurement bots, payroll, a savings circle's treasurer. The agent keeps its speed and the fuses keep it inside the owner's rules. Set up in three taps from one of 11 templates.", "发票与应付账款智能体、采购机器人、发薪、储蓄互助会的会头。智能体照样快，保险丝让它守在所有者的规则之内。从 11 个模板之一开始，三步设置完成。") },
    { h: t("Agent platforms and wallets", "智能体平台与钱包"), p: t("Give every user's agent a wallet with fuses: one factory call on X Layer, or one line of MCP for Claude, Cursor and any MCP client.", "给每位用户的智能体配一个带保险丝的钱包：在 X Layer 上调用一次工厂合约，或为 Claude、Cursor 及任何 MCP 客户端加一行 MCP 配置。") },
    { h: t("Circuit designers", "电路设计者"), p: t("Write a rule in Fuse Studio, or bring your own NAND circuit. Tape it out, list it, and every wallet that installs it pays you on every decision, the no's included.", "在 Fuse Studio 里写规则，或带上你自己的 NAND 电路。流片、上架，每个安装它的钱包每次决策都向你付费，说“否”的也算。") },
  ];
  const STUDIO: [string, string][] = [
    [t("Write the rule", "写下规则"), t("Plain conditions joined with all, any, at least or none, or one of 13 ready-made rules.", "用「全部」「任一」「至少」「都不」组合简单条件，或从 13 条现成规则开始。")],
    [t("It compiles", "自动编译"), t("Into NAND gates for TapeOut, then gate golf trims every gate it doesn't need.", "编译成 TapeOut 的 NAND 门电路，再精简掉所有多余的门。")],
    [t("It's proved", "逐一证明"), t("Against your rule on every possible input: 16.7 million for a daily cap, 8.6 billion for a payee rule.", "对所有可能的输入逐一验证：每日限额规则 1670 万种，收款方规则 86 亿种。")],
    [t("Tape it out", "流片上链"), t("From your own wallet on the same page, then list it in the market.", "在同一页面用你自己的钱包流片，然后上架到市场。")],
  ];
  return (
    <section className="h-sec h-designers" id="designers" ref={root} aria-labelledby="designers-h">
      <div className="h-wrap h-split">
        <h2 className="h-display h-h2" id="designers-h">{t(<>A fuse is a product. It <Live>pays you</Live> every time it decides.</>, <>保险丝就是产品。它每做一次决策，都<Live>付你一次钱</Live>。</>)}</h2>
        <div>
          <Reveal className="h-lead" text={t(
            "Each fuse charges a small fee in USD₮0 every time it checks a payment, in the same call as the payment. Blocked attempts pay too: stopping a scam is the job. Wallet owners prepay, so there are no seats, licences or subscriptions.",
            "每个保险丝每检查一笔付款，都会在同一次调用中收取一小笔 USD₮0 费用。被拦截的尝试同样付费：拦下诈骗正是它的职责。钱包所有者预付费用，没有席位、授权费或订阅。",
          )} />
          <div className="h-split-bar" role="img" aria-label={t("Every fee: 90% to whoever holds the circuit NFT, 10% to Fusebox, capped at 20% in the contract", "每笔费用：90% 归电路 NFT 持有者，10% 归 Fusebox，合约上限 20%")}>
            <div className="a"><i /><b>90%</b><span>{t("to whoever holds the circuit NFT", "归电路 NFT 的持有者")}</span></div>
            <div className="b"><i /><b>10%</b><span>{t("to Fusebox, capped at 20% in the contract", "归 Fusebox，合约上限 20%")}</span></div>
          </div>
          <table className="h-fees">
            <caption>{t("Fee per check, set by each fuse's designer", "每次检查的费用，由各保险丝的设计者设定")}</caption>
            <tbody>{FEES.map((f) => <tr key={f.name}><th scope="row">{f.name}</th><td>{f.fee} USD₮0</td></tr>)}</tbody>
          </table>
        </div>
      </div>
      <div className="h-wrap h-studio">
        <div className="h-studio-h">
          <h3 className="h-display h-h3">{t("No circuit yet? Write the rule. Fuse Studio builds it.", "还没有电路？写下规则，Fuse Studio 帮你造。")}</h3>
          <Btn href="/app/studio" label={t("Open Fuse Studio", "打开 Fuse Studio")} />
        </div>
        <ol className="h-path">{STUDIO.map(([b, p]) => <li key={b}><b>{b}</b><p>{p}</p></li>)}</ol>
      </div>
      <div className="h-wrap h-who">
        <h3 className="h-display h-h3">{t("For anyone who lets an agent touch money", "适合每个让智能体碰钱的人")}</h3>
        <dl>{WHO.map((w) => <div key={w.h}><dt>{w.h}</dt><dd>{w.p}</dd></div>)}</dl>
      </div>
    </section>
  );
}
