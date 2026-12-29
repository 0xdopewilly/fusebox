"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useMagnetic } from "@/components/kit/Magnetic";
import { drawWhenSeen } from "@/components/kit/draw";
import NumFlow from "@/components/kit/NumFlow";
import "@/app/app/v2-build.css";
import { useMarket } from "@/lib/useMarket";
import { LAYERS } from "@/lib/fuses";
import { short, OKLINK } from "@/lib/hooks";
import Netlist from "@/components/landing/Netlist";
import ChainNetlist from "./ChainNetlist";
import Loading from "./Loading";
import MarketInstall from "./MarketInstall";
import { Responsive } from "./m/useMobile";
import { MarketMobile, textZh } from "./m/MarketMobile";
import { useLang } from "@/lib/i18n";

const SAY: Record<string, string> = {
  "daily-cap": "No more than the owner's cap in a UTC day, however the agent is asked.",
  "payee-guard": "Saved payees only, with a trial amount for new ones until their cooling-off ends.",
  breaker: "Trips on a payment to a stranger and stays blown until the owner resets it.",
  "approval-2of3": "Above a threshold, two of three approvers must sign that exact payment.",
  "repeat-guard": "Refuses the same payment twice inside the window unless the owner clears the repeat.",
};

/**
 * The fuse market as a bento grid with a magnetic hover highlight (after @jh3yy on Kites Motion): one panel glides to
 * the fuse under the pointer and its netlist lights up, then fades slowly when the pointer moves on. Each netlist draws
 * itself wire by wire as it scrolls in (after @lucasmarkes__), and every number rolls into place (after @mbarvian).
 */
export default function MarketView() {
  const { data, error } = useMarket();
  const { t, zh } = useLang();
  const grid = useRef<HTMLDivElement>(null);
  const has = !!data;
  useMagnetic(grid, [has, data?.fuses.length]);
  useEffect(() => {
    if (!grid.current) return;
    const offs = [...grid.current.querySelectorAll(".bm-net")].map((el, k) => drawWhenSeen(el, 0.1 + (k % 3) * 0.12));
    return () => offs.forEach((f) => f());
  }, [has]);
  // the most used fuse leads, the rest keep the registry's order
  const fuses = data ? [...data.fuses].sort((a, b) => (b.decisions - a.decisions) || (a.fuseId - b.fuseId)) : [];
  return <Responsive mobile={data ? <MarketMobile data={data} /> : <div className="page"><Loading label={t("Reading the fuse registry", "正在读取保险丝注册表")} error={error} /></div>} desktop={
    <div className="page bd-page bd-market">
      <section className="try-head">
        <h1 className="disp" data-a>{t(<>The fuse <span className="hl">market</span>.</>, <>保险丝<span className="hl">市场</span>。</>)}</h1>
        <div className="bd-side" data-a><p>{t("Every fuse here is a NAND circuit taped out on TapeOut and listed in Fusebox's registry on X Layer. Wallets install them; designers earn every time one decides.", "这里的每个保险丝都是在 TapeOut 上流片、并在 X Layer 上的 Fusebox 注册表中上架的 NAND 电路。钱包安装它们；保险丝每做一次决策，设计者就有一笔收益。")}</p></div>
      </section>
      {!data ? <Loading label={t("Reading the fuse registry", "正在读取保险丝注册表")} error={error} /> : (
        <>
          <section className="bm-stats" data-a>
            <div><span>{t("Fuses listed", "已上架保险丝")}</span><b><NumFlow value={data.fuses.length} /></b></div>
            <div><span>{t("Decisions made", "已做决策")}</span><b><NumFlow value={data.totalDecisions} /></b></div>
            <div><span>{t("Earned by designers", "设计者收益")}</span><b className="lime"><NumFlow value={Number(data.totalEarned).toFixed(5)} /><small>USD₮0</small></b></div>
            <div><span>{t("Fusebox keeps", "Fusebox 保留")}</span><b><NumFlow value={data.protocolBps / 100} />%<small>{t(`${Number(data.protocolEarned).toFixed(5)} USD₮0 so far, capped at 20%`, `目前 ${Number(data.protocolEarned).toFixed(5)} USD₮0，上限 20%`)}</small></b></div>
          </section>
          <h2 className="sr">{t("Listed fuses", "已上架的保险丝")}</h2>
          <div className="bm-grid mg" ref={grid} data-a>
            <div className="mg-panel" aria-hidden="true" />
            {fuses.map((f, i) => {
              const layout = f.original ? LAYERS.find((l) => l.key === f.key) : undefined;
              const name = f.meta?.name ?? f.name;
              return (
                <article className={`bm-tile${i === 0 ? " big" : ""}`} key={f.fuseId} data-tile>
                  <div className="bm-net">{layout && <Netlist f={layout} />}<ChainNetlist processor={f.processor} circuitId={f.circuitId} nIn={f.nIn} pinned={f.netlistHash} draw={!layout} /></div>
                  <div className="bm-tags">
                    {i === 0 && <span className="bm-tag on">{t("Most used", "使用最多")}</span>}
                    {!f.original && <span className="bm-tag">{t("Alternative design", "替代设计")}</span>}
                    {f.onAtlas && <span className="bm-tag">{t("Running on Atlas", "在 Atlas 上运行")}</span>}
                    {!f.listed && <span className="bm-tag red">{t("Delisted", "已下架")}</span>}
                  </div>
                  <h3><Link href={`/app/fuse/${f.fuseId}`}>{name}</Link></h3>
                  <p className="bm-say">{textZh(f.meta?.summary ?? (f.original ? SAY[f.key] : "") ?? "", zh)}</p>
                  <dl className="bm-nums">
                    <div><dt>{t("Per check", "每次检查")}</dt><dd><NumFlow value={String(Number(f.fee))} /> <small>USD₮0</small></dd></div>
                    <div><dt>{t("Decisions", "决策")}</dt><dd><NumFlow value={f.decisions} /></dd></div>
                    <div><dt>{t("Earned", "收益")}</dt><dd className="lime"><NumFlow value={Number(f.lifetimeEarned).toFixed(4)} /></dd></div>
                  </dl>
                  <p className="bm-by">{t(<>Fuse {f.fuseId}, <a href={`${OKLINK}/address/${f.processor}`} target="_blank" rel="noreferrer">circuit #{f.circuitId} ↗</a>, by {short(f.designer)}</>, <>保险丝 {f.fuseId}，<a href={`${OKLINK}/address/${f.processor}`} target="_blank" rel="noreferrer">电路 #{f.circuitId} ↗</a>，设计者 {short(f.designer)}</>)}</p>
                  <div className="bm-act">
                    {f.listed && <MarketInstall fuseId={f.fuseId} name={f.name} />}
                    <Link className="bm-open" href={`/app/fuse/${f.fuseId}`}>{t("Open", "打开")} <span aria-hidden="true">→</span></Link>
                  </div>
                </article>
              );
            })}
            <article className="bm-tile bm-yours" data-tile>
              <div className="bm-plus" aria-hidden="true"><svg viewBox="0 0 120 60"><path className="wire" data-depth="0" d="M4 14C40 14 40 30 70 30" /><path className="wire" data-depth="0" d="M4 46C40 46 40 30 70 30" /><path className="wire" data-depth="1" d="M76 30H116" /><rect className="gate" data-depth="1" x="67" y="25" width="10" height="10" /></svg></div>
              <h3>{t("Your fuse here", "你的保险丝")}</h3>
              <p className="bm-say">{t("Duplicate-invoice checks, business hours only, per-payee caps, velocity limits. Build it in Fuse Studio with no code, prove it, tape it out and list it. It pays you on every decision it makes.", "重复发票检查、仅限工作时间、按收款方限额、频率限制。在 Fuse Studio 中无需代码就能构建、证明、流片并上架。它做的每一次决策都会付钱给你。")}</p>
              <div className="bm-act"><Link className="btn lime" href="/app/studio"><span>{t("Build one in Fuse Studio", "在 Fuse Studio 中构建")}</span><span className="k">→</span></Link><Link className="bm-open" href="/app/designers">{t("How selling works", "如何出售")} <span aria-hidden="true">→</span></Link></div>
            </article>
          </div>
        </>
      )}
    </div>
  } />;
}
