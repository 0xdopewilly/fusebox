"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

interface Founder { n: number; wallet: string; owner: string; payments: number; handle: string | null }
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** The first ten Fusebox wallets owned outside the team, read live from X Layer. Hidden until the first one exists. */
export default function Founders() {
  const { t } = useLang();
  const [list, setList] = useState<Founder[] | null>(null);
  const [slots, setSlots] = useState(10);
  useEffect(() => {
    fetch("/api/founders").then((r) => (r.ok ? r.json() : Promise.reject())).then((j: { slots: number; founders: Founder[] }) => { setSlots(j.slots); setList(j.founders); }).catch(() => setList([]));
  }, []);
  const filled = list ?? [];
  if (!filled.length) return null;
  return (
    <section className="h-sec h-founders" id="founders" aria-labelledby="founders-h">
      <div className="h-wrap h-split">
        <h2 className="h-display h-h2" id="founders-h">{t(`The first ten wallets from outside the team. ${filled.length} of ${slots} taken.`, `团队以外的前十个钱包，已有 ${filled.length} / ${slots} 个。`)}</h2>
        <p className="h-lead">{t("Each one is read straight from X Layer, and founding testers keep their place here. Set up a wallet in three taps and yours appears next.", "每一个都直接读取自 X Layer，创始测试者会一直留在这里。三步搭建一个钱包，下一个就是你。")}</p>
      </div>
      <div className="h-wrap">
        <ol className="h-slots">
          {Array.from({ length: slots }, (_, i) => {
            const f = filled[i];
            if (f) return <li key={i} className="on"><a href={`/app/w/${f.wallet}`}><b>{f.handle ? `@${f.handle}` : short(f.owner)}</b><span>{t(`${f.payments} payment${f.payments === 1 ? "" : "s"} so far`, `已付款 ${f.payments} 笔`)}</span></a></li>;
            if (i === filled.length) return <li key={i} className="next"><a href="/app/new"><b>{t("Yours?", "你的？")}</b><span>{t("Wire up a wallet →", "搭建一个钱包 →")}</span></a></li>;
            return <li key={i} aria-label={t("Open slot", "空位")}><span /></li>;
          })}
        </ol>
      </div>
    </section>
  );
}
