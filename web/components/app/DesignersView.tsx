"use client";
import Link from "next/link";
import { useMarket } from "@/lib/useMarket";
import { short, fmt, OKLINK } from "@/lib/hooks";
import DesignerTools from "./DesignerTools";
import Loading from "./Loading";
import { Responsive } from "./m/useMobile";
import SellMobile from "./m/SellMobile";
import { useLang } from "@/lib/i18n";
import { useEffect, useRef } from "react";
import NumFlow from "@/components/kit/NumFlow";
import { useMagnetic } from "@/components/kit/Magnetic";
import { drawWhenSeen } from "@/components/kit/draw";
import "@/app/app/v2-build.css";

/** Hairline icons for the four steps: each path is a wire, drawn in order of its depth when the row scrolls in. */
const ICONS: React.ReactNode[] = [
  <><path className="wire" data-depth="0" d="M4 12H16C24 12 24 22 30 22" /><path className="wire" data-depth="0" d="M4 32H16C24 32 24 22 30 22" /><rect className="gate" data-depth="1" x="30" y="16" width="12" height="12" /><path className="wire" data-depth="2" d="M42 22H60" /></>,
  <><rect className="wire" data-depth="0" x="16" y="8" width="28" height="28" /><path className="wire" data-depth="1" d="M22 8V2M30 8V2M38 8V2M22 36V42M30 36V42M38 36V42M16 16H10M16 28H10M44 16H50M44 28H50" /><rect className="gate" data-depth="2" x="26" y="18" width="8" height="8" /></>,
  <><path className="wire" data-depth="0" d="M8 6H52V38H8Z" /><path className="wire" data-depth="1" d="M8 16H52M8 27H52M22 6V38" /><rect className="gate" data-depth="2" x="12" y="19" width="6" height="5" /></>,
  <><circle className="wire" data-depth="0" cx="24" cy="22" r="14" /><path className="wire" data-depth="1" d="M24 14V30M19 18H27M20 26H28" /><path className="wire" data-depth="2" d="M40 10A16 16 0 0 1 40 34M46 6A22 22 0 0 1 46 38" /></>,
];

const STEPS = [
  ["Design the circuit", "Write it as NAND gates (plus LATCH bits if it needs memory) with the Fusebox toolchain, which builds, simulates and exhaustively tests TAP-02 netlists. It reads one socket: the payment's inputs, laid out bit by bit."],
  ["Tape it out on TapeOut", "Mint one transistor per gate on an X Layer processor and call tapeout(). You get the circuit NFT. Our first four fuses cost about 0.03 OKB in total."],
  ["List it in the registry", "registry.list(processor, circuitId, socket, netlistHash, fee, uri). The registry checks the processor's code, the gate budget and the netlist hash, then wallets can install it."],
  ["Earn on every decision", "Each time a wallet's payment runs through your fuse, you earn your fee in USD₮0, the no's included. Claim with claim(fuseId, to). Sell the NFT and the income moves with it."],
];
const STEPS_ZH = [
  ["设计电路", "用 NAND 门写出它（需要记忆时再加 LATCH 位），借助 Fusebox 工具链：它可以构建、模拟并穷举测试 TAP-02 网表。电路读取一个插槽：付款的各项输入，逐位排列。"],
  ["在 TapeOut 上流片", "在 X Layer 的处理器上为每个门铸造一个晶体管，然后调用 tapeout()。你会得到电路 NFT。我们最初的四个保险丝总共花了约 0.03 OKB。"],
  ["在注册表中上架", "registry.list(processor, circuitId, socket, netlistHash, fee, uri)。注册表会检查处理器的代码、门数预算和网表哈希，之后钱包就可以安装它。"],
  ["每次决策都有收益", "每当钱包的付款经过你的保险丝，你就以 USD₮0 赚取费用，拒绝的也算。用 claim(fuseId, to) 领取。卖掉 NFT，收入也随之转移。"],
];

export default function DesignersView() {
  const { data, error } = useMarket();
  const { t, zh } = useLang();
  const steps = useRef<HTMLDivElement>(null);
  const has = !!data;
  useMagnetic(steps, [has]);
  useEffect(() => drawWhenSeen(steps.current, 0.1), [has]);
  const byDesigner = new Map<string, { fuses: number; decisions: number; life: number; earned: number }>();
  data?.fuses.forEach((f) => { const d = byDesigner.get(f.designer) ?? { fuses: 0, decisions: 0, life: 0, earned: 0 }; d.fuses++; d.decisions += f.decisions; d.life += Number(f.lifetimeEarned); d.earned += Number(f.earned); byDesigner.set(f.designer, d); });
  return <Responsive mobile={data ? <SellMobile market={data} /> : <div className="page"><Loading label={t("Reading the fuse registry", "正在读取保险丝注册表")} error={error} /></div>} desktop={
    <div className="page bd-page bd-designers">
      <section className="try-head">
        <h1 className="disp" data-a>{t(<>Sell a <span className="hl">fuse</span>.</>, <>出售<span className="hl">保险丝</span>。</>)}</h1>
        <div className="bd-side" data-a><p>{t(<>A fuse is a product. Tape out a circuit once, list it, and it pays you {data ? `${100 - data.protocolBps / 100}%` : "90%"} of its fee every time a wallet runs a payment through it. No toolchain needed: <Link className="lime" href="/app/studio">build, prove and tape one out in Fuse Studio →</Link></>, <>保险丝是一件产品。电路流片一次、上架之后，每当钱包有付款经过它，你就能拿到其费用的 {data ? `${100 - data.protocolBps / 100}%` : "90%"}。无需工具链：<Link className="lime" href="/app/studio">在 Fuse Studio 中构建、证明并流片 →</Link></>)}</p></div>
      </section>
      <h2 className="sr">{t("How to sell a fuse", "如何出售保险丝")}</h2>
      <div className="bg-steps mg" ref={steps} data-a>
        <div className="mg-panel" aria-hidden="true" />
        {(zh ? STEPS_ZH : STEPS).map(([h, p], i) => (
          <article className="bg-step" key={i} data-tile tabIndex={0}>
            <svg className="bg-ico" viewBox="0 0 60 44" aria-hidden="true">{ICONS[i]}</svg>
            <h3>{h}</h3>
            <p>{p}</p>
          </article>
        ))}
      </div>
      <div className="bg-head" data-a>
        <h2 className="disp">{t("Earnings", "收益")}</h2>
        <p>{data ? t(`Read from the registry. Fusebox keeps ${data.protocolBps / 100}% and has earned ${fmt(data.protocolEarned)} USD₮0.`, `读取自注册表。协议保留 ${data.protocolBps / 100}%，已赚 ${fmt(data.protocolEarned)} USD₮0。`) : t("Read from the registry.", "读取自注册表。")}</p>
      </div>
      {!data ? <Loading label={t("Reading the fuse registry", "正在读取保险丝注册表")} error={error} /> : (() => {
        const rows = [...byDesigner].sort((a, b) => b[1].life - a[1].life);
        const top = Math.max(1e-9, ...rows.map(([, v]) => v.life));
        return (
          <div data-a>
            <div className="bg-earn" role="table" aria-label={t("Earnings by designer", "各设计者收益")}>
              <div className="bg-er bg-eh" role="row"><span role="columnheader">{t("Designer", "设计者")}</span><span role="columnheader">{t("Fuses", "保险丝")}</span><span role="columnheader">{t("Decisions", "决策")}</span><span role="columnheader">{t("Lifetime earned", "累计收益")}</span><span role="columnheader">{t("Claimable now", "当前可领取")}</span></div>
              {rows.map(([d, v]) => (
                <div className="bg-er" role="row" key={d}>
                  <span role="cell"><a href={`${OKLINK}/address/${d}`} target="_blank" rel="noreferrer">{short(d)} ↗</a></span>
                  <span role="cell"><NumFlow value={v.fuses} /></span>
                  <span role="cell"><NumFlow value={v.decisions} /></span>
                  <span role="cell" className="bg-life"><b className="lime"><NumFlow value={v.life.toFixed(6)} /></b><i aria-hidden="true"><em style={{ transform: `scaleX(${v.life / top})` }} /></i></span>
                  <span role="cell"><NumFlow value={v.earned.toFixed(6)} /></span>
                </div>
              ))}
            </div>
            <p className="bg-note">{t("Every row is the registry's own ledger: fees are charged in the same call as each decision, so earnings move the moment a wallet uses a fuse.", "每一行都来自注册表自己的账本：费用在每次决策的同一笔调用中收取，所以钱包一用保险丝，收益就立刻到账。")}</p>
          </div>
        );
      })()}
      <DesignerTools market={data} />
    </div>
  } />;
}
