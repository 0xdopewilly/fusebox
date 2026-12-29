"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { DEP } from "@/lib/client-chain";
import { useMarket } from "@/lib/useMarket";
import { useMyWallets } from "@/lib/useMyWallets";
import { amt, short, useAtlas } from "@/lib/hooks";
import { templateOf } from "@/lib/templates";
import type { Explorer } from "@/lib/explorer";
import Digits from "@/components/fx/Digits";
import { Glyph, type GlyphName } from "./Pixel";
import { Responsive, useMobile } from "./m/useMobile";
import { PageChrome } from "./m/chrome";
import { useWallet } from "./WalletProvider";
import { openPanel } from "./Dock";
import { NAV_GROUPS } from "./SideNav";
import { useLang } from "@/lib/i18n";
import MoveKeys from "./MoveKeys";
import { useBuild } from "@/components/kit/useBuild";
import { useMagnetic } from "@/components/kit/Magnetic";
import StatusIsland, { type IslandLine } from "@/components/kit/StatusIsland";
import "@/app/app/v2-play.css";

/** Atlas, the public demo wallet, has its own page like any other wallet. */
export const ATLAS_PATH = `/app/w/${DEP.atlas}`;
export const TRIED_KEY = "fusebox:tried";

/** One line on what each page is for, shown in the home page's map of the app. */
const ABOUT: Record<string, [string, string]> = {
  "/app/try": ["Pick a scam and watch Atlas's fuses stop it. Free, no wallet.", "挑一种骗局，看 Atlas 的保险丝拦下它。免费，无需钱包。"],
  "/app/rob": ["Write a scam message; an AI agent reads it and tries to pay.", "写一条诈骗消息；AI 智能体读完后尝试付款。"],
  "/app/simulate": ["Line up fuses and a day of payments; see every verdict.", "排好保险丝和一天的付款，看每一个判定。"],
  "/app/mine": ["Every Fusebox wallet you own, with one freeze-all button.", "你拥有的每个 Fusebox 钱包，一键全部冻结。"],
  "/app/new": ["Set up an agent wallet from a template in three taps.", "用模板三步搭建一个智能体钱包。"],
  "/app/assistant": ["Say who and how much; your fuses check it; you tap Pay.", "说清付给谁、付多少；保险丝检查；你点付款。"],
  "/app/approve": ["Sign off big payments as one of three approvers.", "作为三位审批人之一，批准大额付款。"],
  "/app/studio": ["Build your own rule with no code, then tape it out.", "零代码搭建自己的规则，然后流片上链。"],
  "/app/market": ["Every fuse on TapeOut, with its record and its fee.", "TapeOut 上的每个保险丝，附带记录和费用。"],
  "/app/designers": ["Design a fuse, list it, and earn on every decision.", "设计保险丝并上架，每次决策都能赚钱。"],
  "/app/explorer": ["Every decision on mainnet, re-run against TapeOut.", "主网上的每个决策，都能对照 TapeOut 重跑。"],
  "/app/x402": ["x402: agents pay for APIs per call, through their fuses.", "x402：智能体按次为 API 付费，经过保险丝。"],
  "/app/status": ["Live health of the RPCs, TapeOut and every service.", "RPC、TapeOut 和各项服务的实时状态。"],
};

const ago = (t: number, zh: boolean) => {
  const s = Math.max(0, Date.now() / 1000 - t);
  if (zh) return s < 90 ? "刚刚" : s < 5400 ? `${Math.round(s / 60)} 分钟前` : s < 129600 ? `${Math.round(s / 3600)} 小时前` : `${Math.round(s / 86400)} 天前`;
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

function useExplorer(ms = 20_000) {
  const [ex, setEx] = useState<Explorer | null>(null);
  useEffect(() => {
    let alive = true;
    const pull = async () => { try { const r = await fetch("/api/explorer", { cache: "no-store" }); if (r.ok) { const j = await r.json(); if (alive) setEx(j); } } catch {} };
    pull(); const id = setInterval(pull, ms);
    return () => { alive = false; clearInterval(id); };
  }, [ms]);
  return ex;
}

function useTried() {
  const [tried, setTried] = useState(false);
  useEffect(() => { try { setTried(!!localStorage.getItem(TRIED_KEY)); } catch {} }, []);
  return tried;
}

const walletName = (w: string, zh: boolean) => {
  if (w.toLowerCase() === DEP.atlas.toLowerCase()) return "Atlas";
  const x = templateOf(w);
  return x ? (zh ? x.nameZh : x.name) : short(w);
};

/** The app's home: who Fusebox is for in one line, where to start, and what's happening on X Layer right now. */
export default function HomeView() {
  const { t, zh } = useLang();
  const { account } = useWallet();
  const mine = useMyWallets(account);
  const ex = useExplorer();
  const { data: market } = useMarket();
  const tried = useTried();
  const { data: atlas } = useAtlas(10_000);
  const root = useRef<HTMLDivElement>(null);
  const rootM = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const isM = useMobile();
  const [hyd, setHyd] = useState(false);
  useEffect(() => { setHyd(true); }, []);
  // the desktop and phone copies are both in the server HTML; build whichever stays after hydration
  useBuild(isM ? rootM : root, "fusebox:home-built", hyd);
  useMagnetic(map, [zh, hyd]);
  const maxDec = Math.max(1, ...(market?.fuses ?? []).filter((f) => f.listed).map((f) => f.decisions));
  // Atlas's last few decisions, narrated one at a time
  const fuseName = (slot: number) => atlas?.fuses[slot]?.name ?? "";
  const island: IslandLine[] = (atlas?.decisions ?? []).slice(0, 5).map((d, i, all) => {
    const next = all[i + 1];
    const blew = d.status.map((st, j) => (st !== "pass" ? fuseName(j) : "")).filter(Boolean);
    return {
      tone: d.allowed ? "ok" : "no",
      top: next ? `${zh ? "之前" : "Before"}: ${next.allowed ? t("paid", "已付") : t("stopped", "已拦截")} ${amt(next.amount)} USD₮0 · ${ago(next.time, zh)}` : t("Atlas, live on X Layer", "Atlas，X Layer 实时"),
      main: d.allowed
        ? t(`Paid ${amt(d.amount)} USD₮0 to ${short(d.to)}`, `已付 ${amt(d.amount)} USD₮0 给 ${short(d.to)}`)
        : t(`Stopped ${amt(d.amount)} USD₮0${blew[0] ? `: ${blew[0]} said no` : ""}`, `拦下 ${amt(d.amount)} USD₮0${blew[0] ? `：${blew[0]} 说不` : ""}`),
    };
  });

  const names = new Map<number, string>((ex?.circuits ?? []).map((c) => [c.fuseId, c.name]));
  const steps: { done: boolean; title: string; sub: string; href?: string; act?: () => void; cta: string }[] = [
    { done: tried, title: t("Try to scam Atlas", "试着骗 Atlas"), sub: t("Free, no wallet. Pick a scam and watch the fuses stop it, live on mainnet.", "免费，无需钱包。挑一种骗局，看保险丝在主网上实时拦下它。"), href: "/app/try", cta: t("Try it", "试试") },
    { done: !!account, title: t("Connect your wallet", "连接你的钱包"), sub: t("OKX Wallet or any browser wallet. Looking is free: nothing is signed.", "OKX 钱包或任意浏览器钱包。查看免费，无需签名。"), act: openPanel, cta: t("Connect", "连接") },
    { done: !!mine?.length, title: t("Wire up a Fusebox wallet", "搭建一个 Fusebox 钱包"), sub: t("Pick a template, set your limits, accept it as yours. Three taps.", "选模板，设限额，接收为你的钱包。三步完成。"), href: "/app/new", cta: t("Set up", "搭建") },
    { done: !!mine?.some((w) => w.decisions > 0), title: t("Make your first payment", "完成第一笔付款"), sub: t("Your agent pays someone you saved, for real, through every fuse.", "你的智能体经过每个保险丝，真实付款给你保存的收款方。"), href: "/app/first", cta: t("Pay", "付款") },
  ];
  const next = steps.findIndex((s) => !s.done);
  const doneN = steps.filter((s) => s.done).length;
  const top = (market?.fuses ?? []).filter((f) => f.listed).sort((a, b) => b.decisions - a.decisions).slice(0, 5);

  const stats: [string, string | null, string?][] = [
    [t("Payments checked", "已检查付款"), ex ? String(ex.totals.decisions) : null],
    [t("Stopped by a fuse", "被保险丝拦下"), ex ? String(ex.totals.stopped) : null, "red"],
    [t("Wallets on mainnet", "主网钱包"), ex ? String(ex.totals.wallets) : null],
    [t("Fuses in the market", "市场中的保险丝"), market ? String(market.fuses.filter((f) => f.listed).length) : null],
    [t("Paid to designers · USD₮0", "已付设计者 · USD₮0"), ex ? Number(ex.totals.designers).toFixed(4) : null, "lime"],
  ];

  const body = (mob: boolean) => (
    <>
      <MoveKeys />
      <div className="hx-stats" data-b="250">
        {stats.map(([k, v, c]) => (
          <div key={k} className="hx-stat"><span className="m">{k}</span><b className={`disp ${c ?? ""}`}>{v === null ? <i className="hx-sk" /> : <Digits value={v} />}</b></div>
        ))}
      </div>

      <div className="hx-grid">
        <div className="hx-col">
          <section className="hx-card hx-start" data-b="420">
            <header className="hx-ch"><h2>{t("Get started", "快速开始")}</h2><span className="mute hx-done">{doneN} / {steps.length} {t("done", "已完成")}</span></header>
            <div className="hx-prog" aria-hidden="true"><i style={{ width: `${(doneN / steps.length) * 100}%` }} /></div>
            <ol className="hx-steps">
              {steps.map((s, i) => {
                const cls = s.done ? "done" : i === next ? "next" : "";
                const cta = s.done ? <span className="hx-ok">{t("Done", "完成")}</span>
                  : s.href ? <Link className={`btn${i === next ? " lime" : ""}`} href={s.href}>{s.cta} <span className="k">→</span></Link>
                  : <button className={`btn${i === next ? " lime" : ""}`} onClick={s.act}>{s.cta} <span className="k">→</span></button>;
                return (
                  <li key={i} className={cls}>
                    <span className="hx-n" aria-hidden="true">{s.done ? <svg viewBox="0 0 20 20"><path d="M5.6 10.4 8.6 13.2 14.4 7" /></svg> : null}</span>
                    <div><b>{s.title}</b><p>{s.sub}</p></div>
                    {cta}
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="hx-card hx-feed" data-b="1000">
            <header className="hx-ch"><h2>{t("Live on X Layer mainnet", "X Layer 主网实时")} <i className="live" /></h2><Link href="/app/explorer">{t("Open the explorer →", "打开浏览器 →")}</Link></header>
            {!ex ? <div className="hx-rows">{Array.from({ length: 6 }, (_, i) => <div key={i} className="hx-row sk" data-b={1080 + i * 70}><i className="hx-sk" /></div>)}</div> : (
              <div className="hx-rows">
                {ex.decisions.slice(0, 8).map((d) => {
                  const blew = d.fuses.filter((f) => f.status !== "pass").map((f) => names.get(f.fuseId) ?? `#${f.fuseId}`);
                  return (
                    <Link key={`${d.wallet}-${d.id}`} className="hx-row" href={`/app/w/${d.wallet}`}>
                      <span className={`hx-v m ${d.allowed ? "ok" : "no"}`}>{d.allowed ? t("Paid", "已付") : t("Stopped", "已拦截")}</span>
                      <span className="hx-what"><b>{amt(d.amount)} {d.usdt0 ? "USD₮0" : t("tokens", "代币")}</b> <span className="mute">{t("to", "给")} {short(d.to as Address)}</span>{d.memo && <em>{d.memo}</em>}</span>
                      <span className="hx-why m">{d.allowed ? t(`${d.fuses.length} fuses held`, `${d.fuses.length} 个保险丝放行`) : blew.length ? `${blew.join(" + ")} ${t("said no", "说不")}` : t("stopped", "已拦截")}</span>
                      <span className="hx-who m">{walletName(d.wallet, zh)}</span>
                      <span className="hx-t m">{ago(d.time, zh)}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="hx-col">
          <section className="hx-card hx-mine" data-b="620">
            <header className="hx-ch"><h2>{t("Your wallets", "你的钱包")}</h2>{account && <span className="mute">{short(account)}</span>}</header>
            {!account ? (
              <div className="hx-empty">
                <Glyph name="mine" size={22} color="var(--lime)" />
                <p>{t("Connect to see every Fusebox wallet you own, its fuses and what its agent paid.", "连接后可以看到你拥有的每个 Fusebox 钱包、它的保险丝和智能体的付款。")}</p>
                <button className="btn lime" onClick={openPanel}>{t("Connect wallet", "连接钱包")} <span className="k">→</span></button>
              </div>
            ) : !mine ? <div className="hx-rows">{Array.from({ length: 2 }, (_, i) => <div key={i} className="hx-row sk"><i className="hx-sk" /></div>)}</div>
            : !mine.length ? (
              <div className="hx-empty">
                <Glyph name="new" size={22} color="var(--lime)" />
                <p>{t("No Fusebox wallet on this address yet. Wire one up from a template in three taps.", "这个地址还没有 Fusebox 钱包。用模板三步搭建一个。")}</p>
                <Link className="btn lime" href="/app/new">{t("Wire up a wallet", "搭建钱包")} <span className="k">→</span></Link>
              </div>
            ) : (
              <>
                <div className="hx-rows">
                  {mine.slice(0, 4).map((w) => (
                    <Link key={w.address} className="hx-w" href={`/app/w/${w.address}`}>
                      <span className={`dot${w.paused ? " red" : ""}`} />
                      <span><b>{walletName(w.address, zh)}</b><span className="m mute">{short(w.address)}</span></span>
                      <span className="m mute">{w.fuses} {t("fuses", "个保险丝")} · {w.decisions} {t("checks", "次检查")}</span>
                      <span className={`m ${w.paused ? "red" : "lime"}`}>{w.paused ? t("Frozen", "已冻结") : t("Live", "运行中")}</span>
                    </Link>
                  ))}
                </div>
                <div className="hx-foot m"><Link href="/app/mine">{t(`All ${mine.length} wallets →`, `全部 ${mine.length} 个钱包 →`)}</Link><Link href="/app/new">{t("+ Wire up another", "+ 再搭建一个")}</Link></div>
              </>
            )}
          </section>

          <section className="hx-card hx-atlas" data-b="1300">
            <header className="hx-ch"><h2>{t("Atlas, the demo agent", "Atlas，演示智能体")}</h2><Link href={ATLAS_PATH}>{t("Watch live →", "实时观看 →")}</Link></header>
            <div className="hx-at">
              <p>{t("A live AI agent with real money on X Layer. Anyone can try to scam it; its fuses decide every payment.", "X Layer 上一个持有真实资金的 AI 智能体。任何人都可以试着骗它；每笔付款都由它的保险丝决定。")}</p>
              <div className="hx-at-k">
                <div><span className="m">{t("Balance", "余额")}</span><b className="disp">{atlas ? <>{amt(atlas.balance)}<small className="m">USD₮0</small></> : <i className="hx-sk" />}</b></div>
                <div><span className="m">{t("Paid", "已付")}</span><b className="disp lime">{atlas ? atlas.counts.allowed : <i className="hx-sk" />}</b></div>
                <div><span className="m">{t("Stopped", "已拦截")}</span><b className="disp red">{atlas ? atlas.counts.blocked : <i className="hx-sk" />}</b></div>
              </div>
              {island.length > 0 && <StatusIsland lines={island} label={t("Atlas's latest decisions", "Atlas 最近的决策")} />}
              <div className="hx-at-f m">{(atlas?.fuses ?? []).map((f) => <span key={f.slot} className={f.latched ? "bad" : ""}><i />{f.name}</span>)}</div>
              <Link className="btn lime" href="/app/try">{t("Try to scam Atlas", "试着骗 Atlas")} <span className="k">→</span></Link>
            </div>
          </section>

          <section className="hx-card hx-fuses" data-b="1600">
            <header className="hx-ch"><h2>{t("Most used fuses", "最常用的保险丝")}</h2><Link href="/app/market">{t("Market →", "市场 →")}</Link></header>
            {!market ? <div className="hx-rows">{Array.from({ length: 5 }, (_, i) => <div key={i} className="hx-row sk"><i className="hx-sk" /></div>)}</div> : (
              <div className="hx-rows">
                {top.map((f) => (
                  <Link key={f.fuseId} className="hx-f" href={`/app/fuse/${f.fuseId}`} style={{ ["--share" as string]: f.decisions / maxDec }}>
                    <span className="hx-share" aria-hidden="true"><i /></span>
                    <span><b>{f.name}</b><span className="m mute">{f.gates} {t("gates", "个门")} · {f.decisions} {t("decisions", "次决策")}</span></span>
                    <span className="m">{amt(f.fee)} <span className="mute">USD₮0</span></span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="hx-map" data-b="1900">
        <header className="hx-ch"><h2>{t("Everything in the app", "应用里的一切")}</h2><span className="mute">{t("pick any page to start", "从任意页面开始")}</span></header>
        <div className="hx-cols" ref={mob ? undefined : map}>
          {!mob && <span className="mg-panel" aria-hidden="true" />}
          {NAV_GROUPS.map((g) => (
            <div key={g.n} className="hx-gcol">
              <div className="hx-gh">{zh ? g.zh : g.en}</div>
              {g.items.filter(([h]) => ABOUT[h]).map(([h, en, zhl, gl]) => (
                <Link key={h} href={h} className="hx-it" data-tile>
                  <Glyph name={gl as GlyphName} size={16} />
                  <span><b>{zh ? zhl : en}</b><span>{zh ? ABOUT[h][1] : ABOUT[h][0]}</span></span>
                  <span className="k" aria-hidden="true">→</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </section>
    </>
  );

  return (
    <Responsive
      mobile={
        <div className="mpage hx-m pl-home" ref={rootM}>
          <PageChrome title="Fusebox" sub={t("Home", "首页")} info={<p>{t("Fusebox is a wallet for AI agents. Your agent asks to pay, and small circuits on X Layer (fuses) check every payment against your rules. One no, and nothing moves.", "Fusebox 是给 AI 智能体用的钱包。智能体发起付款，X Layer 上的小电路（保险丝）按你的规则检查每一笔。只要一个说“不”，资金就不会移动。")}</p>} />
          <div className="hx-hello">
            <h1 className="disp">{t(<>Welcome to <span className="hl">Fusebox</span>.</>, <>欢迎来到 <span className="hl">Fusebox</span>。</>)}</h1>
            <p>{t("A wallet for AI agents. Fuses, small circuits on X Layer, check every payment your agent asks for. One no, and nothing moves.", "给 AI 智能体用的钱包。保险丝（X Layer 上的小电路）检查智能体发起的每一笔付款。只要一个说“不”，资金就不会移动。")}</p>
            <div className="hx-acts"><Link className="btn lime" href="/app/try">{t("Try the free demo", "试试免费演示")} <span className="k">→</span></Link><Link className="btn" href="/app/new">{t("Wire up a wallet", "搭建钱包")}</Link></div>
          </div>
          {body(true)}
        </div>
      }
      desktop={
        <div className="page hx pl-home" ref={root}>
          <div className="grid" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
          <section className="try-head hx-head">
            <h1 className="disp" data-a>{t(<>Welcome to <span className="hl">Fusebox</span>.</>, <>欢迎来到 <span className="hl">Fusebox</span>。</>)}</h1>
            <div className="hx-intro" data-b="180">
              <p>{t("A wallet for AI agents. Your agent asks to pay; fuses, small TapeOut circuits on X Layer, check every payment against your rules. One no, and nothing moves.", "给 AI 智能体用的钱包。智能体发起付款；保险丝（X Layer 上的小型 TapeOut 电路）按你的规则检查每一笔。只要一个说“不”，资金就不会移动。")}</p>
              <div className="hx-acts">
                <Link className="btn lime" href="/app/try" data-cursor={t("Free", "免费")}>{t("Try the free demo", "试试免费演示")} <span className="k">→</span></Link>
                <Link className="btn" href="/app/new">{t("Wire up a wallet", "搭建钱包")}</Link>
                <Link className="hx-doc m" href="/docs">{t("How it works ↗", "工作原理 ↗")}</Link>
              </div>
            </div>
          </section>
          {body(false)}
        </div>
      }
    />
  );
}
