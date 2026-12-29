"use client";
import { useEffect, useRef } from "react";
import { gsap, ScrollTrigger } from "@/lib/gsap";
import { useLang } from "@/lib/i18n";
import Btn from "./Btn";
import { Mark } from "./Nav";
import { armed, reducedMotion } from "./data";

/** The close: one call to action, the links, and a giant wordmark that rises in from below as the page ends, a beat
 *  behind the scroll (after @fazurrehman's footer on Kites Motion). Scrolling back up lowers it again. */
export default function Footer() {
  const { t } = useLang();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current!;
    let st: ScrollTrigger | undefined;
    armed().then(() => {
      if (reducedMotion()) return;
      const word = el.querySelector(".h-word span");
      st = gsap.fromTo(word, { yPercent: 70 }, { yPercent: 0, ease: "none", scrollTrigger: { trigger: el.querySelector(".h-word"), start: "top bottom", end: "bottom bottom", scrub: 0.9 } }).scrollTrigger;
    });
    return () => st?.kill();
  }, []);
  const COLS: [string, [string, string, boolean?][]][] = [
    [t("Product", "产品"), [["/app", t("Open the app", "打开应用")], ["/app/try", t("Try to scam our agent", "试着骗我们的智能体")], ["/app/market", t("Fuse market", "保险丝市场")], ["/app/studio", "Fuse Studio"], ["https://youtu.be/WxclARpLFO0", t("Watch the demo ↗", "观看演示 ↗"), true]]],
    [t("Developers", "开发者"), [["/docs", t("Docs", "文档")], ["https://github.com/0xdopewilly/fusebox", "GitHub ↗", true], ["https://www.npmjs.com/package/fusebox-sdk", "fusebox-sdk ↗", true], ["/app/explorer", t("Explorer", "浏览器")], ["/app/status", t("Status", "状态")]]],
    [t("On chain", "链上"), [["https://www.oklink.com/xlayer/address/0x2583928546a614A2fD993B5C106ED9aD0E781AB6", t("Fuse registry ↗", "保险丝注册表 ↗"), true], ["https://www.oklink.com/xlayer/address/0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355", t("TapeOut circuits ↗", "TapeOut 电路 ↗"), true], ["/onchain", t("This page, stored on X Layer", "存在 X Layer 上的本页")]]],
    [t("Built on", "构建于"), [["https://tapeout.net", "TapeOut ↗", true], ["https://www.okx.com/xlayer", "X Layer ↗", true], ["https://x.com/fuseboxhq", "@fuseboxhq ↗", true]]],
  ];
  return (
    <footer className="h-foot" ref={root}>
      <div className="h-wrap h-close">
        <h2 className="h-display h-h2">{t("Wire it up.", "立即接入。")}</h2>
        <div>
          <p className="h-lead">{t("Give your agent a wallet with fuses on X Layer, or tape out a fuse of your own and earn from every decision it makes.", "在 X Layer 上给你的智能体配一个带保险丝的钱包，或者流片一个你自己的保险丝，从它做出的每次决策中赚取收入。")}</p>
          <div className="h-ctas"><Btn href="/app" label={t("Open the app", "打开应用")} arrow="↗" /><Btn href="/docs" kind="line" label={t("Read the docs", "阅读文档")} /></div>
        </div>
      </div>
      <div className="h-wrap h-links">
        <a className="h-logo" href="#top"><Mark />Fusebox</a>
        {COLS.map(([h, ls]) => (
          <nav key={h} aria-label={h}><p>{h}</p>{ls.map(([href, l, ext]) => <a key={href} href={href} {...(ext ? { target: "_blank", rel: "noreferrer" } : {})}>{l}</a>)}</nav>
        ))}
      </div>
      <div className="h-word" aria-hidden="true"><span>Fusebox</span></div>
    </footer>
  );
}
