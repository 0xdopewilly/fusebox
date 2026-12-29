"use client";
import { useEffect, useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { LAYERS, FUSE_META, type FuseLayout } from "@/lib/fuses";
import { SAY_ZH } from "@/lib/fuseZh";
import { useLang } from "@/lib/i18n";
import Btn from "./Btn";
import { Live } from "./Hero";
import { armed, explorer, reducedMotion } from "./data";

/** Outline icons, 36 px on a 24 grid, 1.5 px strokes. */
const ICONS: Record<string, React.ReactNode> = {
  cap: <><circle cx="12" cy="13" r="8" /><path d="M12 13l4-4M8 5.5V3h8v2.5" /></>,
  payee: <><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></>,
  breaker: <><rect x="6" y="3" width="12" height="18" /><path d="M12 7v5M9.5 12h5M10 17h4" /></>,
  approve: <><circle cx="7" cy="9" r="2.5" /><circle cx="17" cy="9" r="2.5" /><circle cx="12" cy="16" r="2.5" /><path d="M9.5 9h5M8.5 11l2 3M15.5 11l-2 3" /></>,
  repeat: <><path d="M4 10V8a3 3 0 013-3h11l-3-3M20 14v2a3 3 0 01-3 3H6l3 3" /></>,
  alt: <><rect x="4" y="4" width="7" height="7" /><rect x="13" y="4" width="7" height="7" /><rect x="4" y="13" width="7" height="7" /><rect x="13" y="13" width="7" height="7" /></>,
};
const ICON_OF = ["cap", "payee", "breaker", "approve", "repeat"];

const PROCESSOR = "0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355";
const W = 560, H = 150, PAD = 8;

/**
 * Each fuse's real netlist as a hairline figure that draws itself, wire by wire in logic order, the gates landing as
 * their inputs arrive and a leader line sweeping out to the caption (after @lucasmarkes__'s "Hairline isometric line
 * drawings" on Kites Motion). One square per NAND gate; the boxed one on the Breaker is its latch.
 */
function Figure({ f }: { f: FuseLayout }) {
  const { zh } = useLang();
  const cols: Record<number, number[]> = {};
  f.layout.forEach((g, i) => (cols[g.d] ||= []).push(i));
  const pos: Record<number, [number, number]> = {};
  const colX = (d: number) => PAD + 14 + (d / (f.depth + 1)) * (W - 2 * PAD - 14);
  for (let s = 0; s < f.nIn; s++) pos[s] = [PAD, PAD + ((s + 0.5) / f.nIn) * (H - 2 * PAD)];
  Object.entries(cols).forEach(([d, ids]) => ids.forEach((i, k) => { pos[f.layout[i].out] = [colX(+d), PAD + ((k + 0.5) / ids.length) * (H - 2 * PAD)]; }));
  const wires: { d: string; depth: number }[] = [];
  f.layout.forEach((g) => {
    const [x, y] = pos[g.out];
    g.ins.forEach((s) => {
      const p = pos[s]; if (!p) return;
      const mx = (p[0] + x) / 2;
      wires.push({ d: `M${p[0].toFixed(1)} ${p[1].toFixed(1)}C${mx.toFixed(1)} ${p[1].toFixed(1)} ${mx.toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`, depth: g.d });
    });
  });
  wires.sort((a, b) => a.depth - b.depth);
  const s = f.layout.length > 60 ? 4 : 6;
  return (
    <svg className="h-fig" viewBox={`0 0 ${W} ${H}`} aria-label={zh ? `${f.title} 的真实网表，${f.gates} 个门` : `${f.title}'s real netlist, ${f.gates} gates`}>
      <g className="w">{wires.map((w, i) => <path key={i} d={w.d} data-depth={w.depth} pathLength={1} />)}</g>
      <g className="p">{Array.from({ length: f.nIn }, (_, k) => <rect key={k} x={pos[k][0] - 1.5} y={pos[k][1] - 1.5} width="3" height="3" />)}</g>
      <g className="g">
        {f.layout.map((g, i) => {
          const [x, y] = pos[g.out];
          return g.latch
            ? <rect key={i} className="latch" data-depth={g.d} x={x - s} y={y - s} width={s * 2} height={s * 2} />
            : <rect key={i} data-depth={g.d} x={x - s / 2} y={y - s / 2} width={s} height={s} />;
        })}
      </g>
    </svg>
  );
}

export default function Fuses() {
  const { t, zh } = useLang();
  const root = useRef<HTMLElement>(null);
  const bento = useRef<HTMLDivElement>(null);
  const cur = useRef<HTMLElement | null>(null);
  /**
   * One dark panel that glides from tile to tile under the pointer (after @jh3yy's "Bento grid with a magnetic hover
   * highlight" on Kites Motion): 200 ms, cubic-bezier(.25,.1,.25,1), no overshoot, turning from wherever it is if the
   * pointer moves on. On first entry it appears in place and fades in; leaving, it fades out where it is. Each tile's
   * icon lights in about 100 ms and lets go over 500 ms, so a quick pass leaves an afterglow.
   */
  const enter = (tile: HTMLElement) => {
    const b = bento.current!, panel = b.querySelector<HTMLElement>(".h-bento-panel")!;
    const x = tile.offsetLeft, y = tile.offsetTop;
    const first = !cur.current;
    if (cur.current && cur.current !== tile) cur.current.classList.remove("on");
    cur.current = tile; tile.classList.add("on");
    panel.style.width = `${tile.offsetWidth}px`; panel.style.height = `${tile.offsetHeight}px`;
    if (first || reducedMotion()) {
      panel.style.transition = "opacity 0.2s linear";
      panel.style.transform = `translate(${x}px, ${y}px)`;
      void panel.offsetWidth;
      panel.style.transition = "";
    } else panel.style.transform = `translate(${x}px, ${y}px)`;
    panel.classList.add("on");
  };
  const leave = () => {
    const b = bento.current; if (!b) return;
    b.querySelector(".h-bento-panel")!.classList.remove("on");
    cur.current?.classList.remove("on"); cur.current = null;
  };
  const [live, setLive] = useState<Record<string, { decisions: number; stopped: number }>>({});
  useEffect(() => {
    explorer().then((x) => {
      if (!x) return;
      const m: Record<string, { decisions: number; stopped: number }> = {};
      x.circuits.forEach((c) => { if (c.original) m[c.name] = { decisions: c.decisions, stopped: c.stopped }; });
      setLive(m);
    });
  }, []);
  useEffect(() => {
    const el = root.current!;
    let io: IntersectionObserver | undefined;
    const draw = (fig: Element) => {
      const ws = Array.from(fig.querySelectorAll<SVGPathElement>(".w path"));
      const gs = Array.from(fig.querySelectorAll<SVGRectElement>(".g rect"));
      const depth = (n: Element) => Number(n.getAttribute("data-depth"));
      const max = Math.max(1, ...gs.map(depth));
      const per = 0.9 / max; // the whole figure draws in about a second, whatever its depth
      gsap.timeline()
        .fromTo(ws, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.55, ease: "power2.out", stagger: (i) => depth(ws[i]) * per + (i % 7) * 0.02 }, 0)
        .fromTo(gs, { opacity: 0, scale: 0.4, transformOrigin: "50% 50%" }, { opacity: 1, scale: 1, duration: 0.3, ease: "power3.out", stagger: (i) => depth(gs[i]) * per + 0.12 }, 0)
        .fromTo(fig.closest(".h-fz")!.querySelector(".h-lead-line"), { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: "power3.inOut" }, 0.5);
    };
    armed().then(() => {
      if (reducedMotion()) return;
      const rows = Array.from(el.querySelectorAll<HTMLElement>(".h-fz")).filter((r) => r.getBoundingClientRect().top > window.innerHeight * 0.85);
      rows.forEach((r) => { r.querySelectorAll<SVGPathElement>(".w path").forEach((p) => (p.style.strokeDashoffset = "1")); gsap.set(r.querySelectorAll(".g rect"), { opacity: 0 }); gsap.set(r.querySelector(".h-lead-line"), { scaleX: 0 }); });
      io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io!.unobserve(e.target); draw(e.target.querySelector(".h-fig")!); } }), { rootMargin: "0px 0px -20% 0px" });
      rows.forEach((r) => io!.observe(r));
      // hover sends a signal through again
      el.querySelectorAll<HTMLElement>(".h-fz").forEach((r) => r.addEventListener("pointerenter", () => {
        const gs = Array.from(r.querySelectorAll<SVGRectElement>(".g rect"));
        const depth = (n: Element) => Number(n.getAttribute("data-depth"));
        gsap.fromTo(gs, { fill: "#bbfe2f" }, { fill: "rgba(0,0,0,0)", duration: 0.5, ease: "power2.out", stagger: (i) => depth(gs[i]) * 0.03, overwrite: true });
      }));
    });
    return () => io?.disconnect();
  }, []);

  const STEPS: [string, string][] = [
    [t("Designed", "设计"), t("A fuse is a TAP-02 netlist: NAND gates, plus latches for memory. Draw one in TapeOut's toolchain, or write the rule in Fuse Studio.", "保险丝就是一份 TAP-02 网表：NAND 门，外加用于记忆的锁存器。可以用 TapeOut 的工具链设计，也可以在 Fuse Studio 里写规则。")],
    [t("Taped out", "流片"), t("Minted gate by gate on TapeOut's processor on X Layer. The designer holds the circuit NFT.", "在 TapeOut 位于 X Layer 的处理器上逐门铸造。设计者持有电路 NFT。")],
    [t("Evaluated", "求值"), t("Every payment calls TapeOut's eval for each fuse, in the same transaction. A latch keeps its state on-chain.", "每笔付款都在同一笔交易中，为每个保险丝调用 TapeOut 的 eval。锁存器把状态保存在链上。")],
    [t("Paid", "支付"), t("Every check pays whoever holds the circuit NFT, in USD₮0. Sell the NFT and the income goes with it.", "每次检查都以 USD₮0 付给电路 NFT 的持有者。卖掉 NFT，收入随之转走。")],
  ];
  return (
    <section className="h-sec h-fuses" id="fuses" ref={root} aria-labelledby="fuses-h">
      <div className="h-wrap h-split">
        <h2 className="h-display h-h2" id="fuses-h">{t(<>Every fuse is a <Live>TapeOut</Live> circuit.</>, <>每个保险丝都是一个 <Live>TapeOut</Live> 电路。</>)}</h2>
        <p className="h-lead">{t(
          "TapeOut lets anyone design a logic circuit, tape it out on X Layer and own it as an NFT. Fusebox wires those circuits between an AI agent and its money, and every payment runs them through TapeOut's processor before a cent moves.",
          "TapeOut 让任何人都能设计逻辑电路、在 X Layer 上流片，并以 NFT 的形式拥有它。Fusebox 把这些电路接在 AI 智能体和它的钱之间，每笔付款在动用一分钱之前，都要先经 TapeOut 的处理器运行它们。",
        )}</p>
      </div>
      <div className="h-wrap">
        <ol className="h-path">
          {STEPS.map(([k, p]) => <li key={k}><b>{k}</b><p>{p}</p></li>)}
        </ol>
      </div>
      <div className="h-wrap">
        <div className="h-bento" ref={bento} onPointerLeave={leave}>
          <span className="h-bento-panel" aria-hidden="true" />
          {LAYERS.map((f, i) => {
            const m = FUSE_META[f.key];
            const l = live[m.name];
            const inputs = m.chips[0]?.[0].replace(" inputs", "") ?? "";
            return (
              <a className="h-bt h-fz" key={f.key} href={`/app/fuse/${i + 1}`} onPointerEnter={(e) => enter(e.currentTarget)} onFocus={(e) => enter(e.currentTarget)} onBlur={(e) => { if (!bento.current?.contains(e.relatedTarget as Node)) leave(); }}>
                <span className="h-bt-in">
                  <svg className="h-bt-i" viewBox="0 0 24 24" aria-hidden="true">{ICONS[ICON_OF[i]]}</svg>
                  <h3>{m.name}.</h3>
                  <span className="h-bt-say">{t(m.say, SAY_ZH[f.key] ?? m.say)}</span>
                  <span className="h-fz-fig"><Figure f={f} /></span>
                  <span className="h-fz-spec">{zh
                    ? `电路 #${m.circuit}，${f.gates} 个门${f.key === "breaker" ? "（含 1 个锁存器）" : ""}，${inputs} 个输入，每次检查 ${m.fee} USD₮0`
                    : `Circuit #${m.circuit}, ${f.gates} gates${f.key === "breaker" ? " with a latch" : ""}, ${inputs} inputs, ${m.fee} USD₮0 a check`}
                    {l && <><br />{t(`Decided ${l.decisions} payments on mainnet, stopped ${l.stopped}`, `主网决策 ${l.decisions} 笔，拦下 ${l.stopped} 笔`)}</>}
                  </span>
                  <span className="h-cap"><i className="h-lead-line" aria-hidden="true" />{t(`Netlist, depth ${f.depth}`, `网表，深度 ${f.depth}`)}</span>
                </span>
              </a>
            );
          })}
          <a className="h-bt h-bt-alt" href="/app/market" onPointerEnter={(e) => enter(e.currentTarget)} onFocus={(e) => enter(e.currentTarget)} onBlur={(e) => { if (!bento.current?.contains(e.relatedTarget as Node)) leave(); }}>
            <span className="h-bt-in">
              <svg className="h-bt-i" viewBox="0 0 24 24" aria-hidden="true">{ICONS.alt}</svg>
              <h3>{t("Four alternatives.", "四个替代设计。")}</h3>
              <span className="h-bt-say">{t("Circuits #22 to #25 plug into the same sockets with different logic: a ceiling instead of a cap, a spread-out budget, a softer breaker, a different approval rule. Owners swap them in one call.", "#22 至 #25 号电路以不同逻辑接入同样的插槽：用上限代替额度、分摊预算、更温和的断路器、另一种审批规则。所有者一次调用即可替换。")}</span>
              <span className="h-bt-big" aria-hidden="true">9</span>
              <span className="h-fz-spec">{t("Nine circuits in the registry, all live on TapeOut's processor", "注册表中共 9 个电路，全部在 TapeOut 处理器上运行")}</span>
              <span className="h-cap">{t("See all nine in the market →", "在市场里查看全部 9 个 →")}</span>
            </span>
          </a>
        </div>
      </div>
      <div className="h-wrap h-row-end">
        <p className="h-small">{t("All nine run on TapeOut's processor ", "9 个电路都运行在 TapeOut 的处理器上：")}<a href={`https://www.oklink.com/xlayer/address/${PROCESSOR}`} target="_blank" rel="noreferrer">{PROCESSOR.slice(0, 6)}…{PROCESSOR.slice(-4)} ↗</a></p>
        <div className="h-ctas">
          <Btn href="/app/market" kind="line" label={t("See all nine fuses", "查看全部 9 个保险丝")} />
          <Btn href="https://tapeout.net" ext kind="text" label={t("Open TapeOut", "打开 TapeOut")} arrow="↗" />
        </div>
      </div>
    </section>
  );
}
