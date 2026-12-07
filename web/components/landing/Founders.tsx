"use client";
import { useEffect, useRef, useState } from "react";
import { gsap, SplitText, useGSAP, reduced, whenNear } from "@/lib/gsap";
import { useLang } from "@/lib/i18n";

interface Founder { n: number; wallet: string; owner: string; payments: number; handle: string | null }
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const pad = (n: number) => String(n).padStart(2, "0");

/** [11] Founding wallets: the first ten Fusebox wallets owned outside the team, read live from X Layer. Open slots
 *  invite the next tester in. */
export default function Founders() {
  const root = useRef<HTMLElement>(null);
  const { t } = useLang();
  const [list, setList] = useState<Founder[] | null>(null);
  const [slots, setSlots] = useState(10);
  useEffect(() => {
    fetch("/api/founders").then((r) => (r.ok ? r.json() : Promise.reject())).then((j: { slots: number; founders: Founder[] }) => { setSlots(j.slots); setList(j.founders); }).catch(() => setList([]));
  }, []);
  useGSAP((_, contextSafe) => {
    let undo: void | (() => void);
    const cancel = whenNear(root.current, contextSafe!(() => { undo = (() => {
      const el = root.current!;
      if (reduced()) return;
      const h = SplitText.create(el.querySelector("h2")!, { type: "lines", linesClass: "line-mask", mask: "lines" });
      gsap.timeline({ scrollTrigger: { trigger: el.querySelector(".body"), start: "top 75%" } })
        .from(h.lines, { yPercent: 105, duration: 1.2, stagger: 0.08 })
        .from(el.querySelector(".lead"), { y: 24, autoAlpha: 0, duration: 0.9 }, 0.25)
        .from(el.querySelectorAll(".fw-slot"), { y: 26, autoAlpha: 0, duration: 0.7, stagger: 0.05 }, 0.3);
    })(); }));
    return () => { cancel(); if (typeof undo === "function") undo(); };
  }, []);
  const filled = list ?? [];
  const firstOpen = filled.length + 1;
  return (
    // the wall shows once the first outside wallet takes a slot: ten empty slots read as an empty room
    <section className="founders-sec" ref={root} id="founders" hidden={!filled.length}>
      <div className="wrap sh">
        <div className="m lime">[11]</div><div className="m mute">{t("Founding wallets", "创始钱包")}</div>
        <div className="m mute" style={{ gridColumn: "5 / 7" }}>{t("Read live from X Layer", "实时读取自 X Layer")}</div>
      </div>
      <div className="wrap body">
        <h2 className="disp">{t(<>The first ten.<br /><span className="lime">{filled.length ? `${filled.length} of ${slots} taken.` : "Slot 01 is open."}</span></>, <>最初的十个。<br /><span className="lime">{filled.length ? `已有 ${filled.length} / ${slots} 个。` : "01 号位仍空着。"}</span></>)}</h2>
        <p className="lead">{t(
          "The first ten Fusebox wallets owned by someone outside the team, each read straight from X Layer. Founding testers keep their slot on this wall: set up a wallet in three taps and yours appears here.",
          "由团队以外的人拥有的前十个 Fusebox 钱包，每一个都直接读取自 X Layer。创始测试者会永久留在这面墙上：三步搭建一个钱包，你的名字就会出现在这里。",
        )}</p>
        <div className="fw-grid" aria-busy={list === null}>
          {Array.from({ length: slots }, (_, i) => {
            const f = filled[i];
            if (f) return (
              <a key={i} className="fw-slot on" href={`/app/w/${f.wallet}`}>
                <span className="m n">#{pad(f.n)}</span>
                <b>{f.handle ? `@${f.handle}` : short(f.owner)}</b>
                <span className="m s">{short(f.wallet)} · {t(`${f.payments} payment${f.payments === 1 ? "" : "s"}`, `${f.payments} 笔付款`)}</span>
              </a>
            );
            const next = i + 1 === firstOpen;
            return next && list !== null ? (
              <a key={i} className="fw-slot open next" href="/app/new">
                <span className="m n">#{pad(i + 1)}</span>
                <b>{t("Yours?", "你的？")}</b>
                <span className="m s">{t("Wire up a wallet →", "搭建一个钱包 →")}</span>
              </a>
            ) : (
              <div key={i} className="fw-slot open">
                <span className="m n">#{pad(i + 1)}</span>
                <b>{t("Open", "空位")}</b>
                <span className="m s">{list === null ? t("Reading X Layer…", "正在读取 X Layer…") : t("3 taps to claim", "三步即可占位")}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
