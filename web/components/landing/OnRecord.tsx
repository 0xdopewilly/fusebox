"use client";
import { useEffect, useRef, useState } from "react";
import type { Explorer, ExCircuit, ExDecision, ExFuse } from "@/lib/explorer";
import { SOCKETS } from "@/lib/sockets";
import { outBit, unpack, type Pin } from "@/lib/bits";
import { gsap, reduced } from "@/lib/gsap";
import { useLang } from "@/lib/i18n";

const ROWS = 6;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const money = (v: string) => { const n = Number(v); return n === 0 ? "0" : String(Number(n.toFixed(n < 0.01 ? 4 : 2))); };
function ago(ts: number, zh: boolean) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 5400) return zh ? `${Math.max(1, Math.round(s / 60))} 分钟前` : `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 129600) return zh ? `${Math.round(s / 3600)} 小时前` : `${Math.round(s / 3600)}h ago`;
  return zh ? `${Math.round(s / 86400)} 天前` : `${Math.round(s / 86400)}d ago`;
}

type Stop = { d: ExDecision; f: ExFuse; c: ExCircuit };
type Run = { state: "idle" | "run" | "err" } | { state: "done"; out: string; same: boolean };

/** The latest stopped payment whose "no" came from a fuse without memory: it replays exactly from the recorded bits. */
function latestStop(x: Explorer): Stop | null {
  const byId = new Map(x.circuits.map((c) => [c.fuseId, c]));
  for (const d of x.decisions) {
    if (d.allowed) continue;
    for (const f of d.fuses) {
      const c = byId.get(f.fuseId);
      if (f.status === "blew" && c && c.nState === 0 && f.output !== "0x") return { d, f, c };
    }
  }
  return null;
}

/**
 * [05] On the record: the explorer on the landing page. The latest real decisions from X Layer, and a replay of the
 * latest stop, re-run on TapeOut's processor in the visitor's browser.
 */
export default function OnRecord() {
  const root = useRef<HTMLElement>(null);
  const { t, zh } = useLang();
  const [data, setData] = useState<Explorer | null>(null);
  const [run, setRun] = useState<Run>({ state: "idle" });
  const stop = data ? latestStop(data) : null;

  // load when the section comes near, not with the hero
  useEffect(() => {
    const el = root.current; if (!el) return;
    let alive = true, tries = 0;
    const load = () => fetch("/api/explorer").then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Explorer) => { if (alive) setData(j); })
      .catch(() => { if (alive && ++tries < 5) setTimeout(load, 5000); });
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "900px 0px" });
    io.observe(el);
    return () => { alive = false; io.disconnect(); };
  }, []);

  async function replay(s: Stop) {
    setRun({ state: "run" });
    try {
      const { runOnChain } = await import("@/components/app/RunCircuit");
      const r = await runOnChain(s.c.processor, s.c.circuitId, s.f.input, 0);
      setRun({ state: "done", out: r.out, same: outBit(r.out) === outBit(s.f.output) });
    } catch { setRun({ state: "err" }); }
  }
  // the replay runs by itself once the card is on screen
  useEffect(() => {
    if (!stop || run.state !== "idle") return;
    const card = root.current?.querySelector(".or-replay"); if (!card) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); replay(stop); } }, { threshold: 0.25 });
    io.observe(card);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop?.d.tx]);

  useEffect(() => {
    if (!data || reduced() || !root.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(".or-row", { autoAlpha: 0, x: -18 }, { autoAlpha: 1, x: 0, duration: 0.7, stagger: 0.07, ease: "power3.out" });
      gsap.fromTo(".or-replay", { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.9, delay: 0.2, ease: "power3.out" });
    }, root);
    return () => ctx.revert();
  }, [!!data]); // eslint-disable-line react-hooks/exhaustive-deps

  const names = new Map((data?.circuits ?? []).map((c) => [c.fuseId, c.name]));
  const T = data?.totals;
  const pins = stop ? ((SOCKETS[stop.c.socket]?.pins ?? []) as readonly Pin[]) : [];
  const fields = stop && pins.reduce((s, p) => s + p[1], 0) === stop.c.nIn ? unpack(stop.f.input, pins) : [];

  return (
    <section className="onrec" ref={root} id="explorer" aria-labelledby="explorer-h">
      <div className="wrap sh">
        <div className="m lime">[05]</div><div className="m mute">{t("On the record", "链上存证")}</div>
        <div className="m mute ot-links" style={{ gridColumn: "5 / 7" }}><a href="/app/explorer">{t("The Fusebox explorer →", "Fusebox 浏览器 →")}</a></div>
      </div>
      <div className="wrap ot-h">
        <h2 className="disp" id="explorer-h">{t(<>Don&apos;t trust us. <span className="lime">[Replay it]</span>.</>, <>别信我们，<span className="lime">[自己重跑]</span>。</>)}</h2>
        <p>{t(
          "Every payment a Fusebox wallet decides is written on X Layer with the exact bits each circuit was given and the bit it answered. The Fusebox explorer decodes all of them, and re-runs any decision on TapeOut's processor, right in your browser.",
          "Fusebox 钱包决策的每一笔付款都写在 X Layer 上，连同每个电路收到的确切比特和它回答的比特。Fusebox 浏览器会解码所有这些记录，并在你的浏览器里直接用 TapeOut 的处理器重新运行任意一次决策。",
        )}</p>
      </div>

      <div className="wrap"><div className="or-body">
        <div className="or-feed">
          <div className="or-cap m"><span><span className="live" />{t("Latest decisions · X Layer mainnet", "最新决策 · X Layer 主网")}</span>
            {T && <span className="mute">{t(`${T.decisions} decided · ${T.paid} paid · `, `已决策 ${T.decisions} · 放行 ${T.paid} · `)}<b className="red">{t(`${T.stopped} stopped`, `拦截 ${T.stopped}`)}</b></span>}
          </div>
          {!data && Array.from({ length: ROWS }, (_, i) => <div className="or-row or-ghost" key={i} aria-hidden="true"><i /><i /><i /></div>)}
          {data?.decisions.slice(0, ROWS).map((d) => (
            <a key={`${d.tx}-${d.logIndex}`} className="or-row" href={`/app/explorer/tx/${d.tx}`} data-cursor={t("Inspect", "查看")}>
              <span className="m mute">{ago(d.time, zh)}</span>
              <b className={`or-v m ${d.allowed ? "ok" : "no"}`}>{d.allowed ? t("Paid", "放行") : t("Stopped", "拦截")}</b>
              <span className="m">{money(d.amount)} <small className="mute">USD₮0</small></span>
              <span className="or-chips" aria-label={t(`${d.fuses.length} fuses`, `${d.fuses.length} 个保险丝`)}>{d.fuses.map((f, i) => <i key={i} className={f.status === "pass" ? "ok" : "no"} title={names.get(f.fuseId) ?? ""} />)}</span>
              <span className="m or-who">{d.allowed ? <span className="mute">{short(d.wallet)}</span> : <span className="red">{d.fuses.filter((f) => f.status !== "pass").map((f) => names.get(f.fuseId) ?? `#${f.fuseId}`).join(", ")}</span>}</span>
              <span className="m lime or-go" aria-hidden="true">→</span>
            </a>
          ))}
        </div>

        <div className="or-replay">
          <div className="m lime or-k">{t("Replay · the latest stop", "重放 · 最近一次拦截")}</div>
          {stop ? (
            <>
              <h3 className="disp">{t(<>{stop.c.name} <span className="red">said no</span>.</>, <>{stop.c.name} <span className="red">说了“否”</span>。</>)}</h3>
              <p className="m mute or-meta">{t(`${money(stop.d.amount)} USD₮0 · ${ago(stop.d.time, false)} · circuit #${stop.c.circuitId}`, `${money(stop.d.amount)} USD₮0 · ${ago(stop.d.time, true)} · 电路 #${stop.c.circuitId}`)}</p>
              {fields.length > 0 && <div className="or-pins m">{fields.map((p) => <span key={p.name}><em>{p.name}</em><b>{p.value}</b></span>)}</div>}
              <div className="or-term m">
                <div><span className="mute">$</span> eval({stop.c.circuitId}, {stop.f.input})</div>
                <div><span className="mute">{t("recorded on X Layer", "X Layer 上的记录")}</span> <span className="red">{stop.f.output}</span></div>
                <div className={`or-live ${run.state === "done" ? (run.same ? "ok" : "no") : ""}`}>
                  {run.state === "idle" && <span className="mute">{t("waiting…", "等待中…")}</span>}
                  {run.state === "run" && <span className="mute">{t("asking TapeOut's processor…", "正在询问 TapeOut 的处理器…")}<i className="or-caret" /></span>}
                  {run.state === "err" && <span className="red">{t("X Layer didn't answer.", "X Layer 没有回应。")}</span>}
                  {run.state === "done" && (run.same
                    ? <span>{t(<>re-run just now <b>{run.out}</b> ✓ same answer</>, <>刚刚重跑 <b>{run.out}</b> ✓ 回答一致</>)}</span>
                    : <span className="red">{t(`re-run just now ${run.out} ✗ differs`, `刚刚重跑 ${run.out} ✗ 不一致`)}</span>)}
                </div>
              </div>
              <div className="or-acts m">
                <button onClick={() => replay(stop)} disabled={run.state === "run"} data-cursor={t("Run", "运行")}>{t("Run it again ↻", "再跑一次 ↻")}</button>
                <a href={`/app/explorer/tx/${stop.d.tx}`} className="lime">{t("Open this decision →", "打开这次决策 →")}</a>
              </div>
            </>
          ) : (
            <p className="m mute or-meta">{data ? t("No stops yet.", "暂无拦截。") : t("Reading X Layer…", "正在读取 X Layer…")}</p>
          )}
        </div>
      </div></div>

      <div className="wrap ot-cta">
        <a className="btn lime" href="/app/explorer" data-cursor={t("Open", "打开")}><span className="roll"><span>{t("Open the explorer", "打开浏览器")}</span><span aria-hidden="true">{t("Open the explorer", "打开浏览器")}</span></span> <span className="k">→</span></a>
        <a className="btn line" href="/app/fuse/5#run" data-cursor={t("Run", "运行")}><span className="roll"><span>{t("Run a fuse on chain yourself", "亲自在链上运行保险丝")}</span><span aria-hidden="true">{t("Run a fuse on chain yourself", "亲自在链上运行保险丝")}</span></span> <span className="k">→</span></a>
      </div>
    </section>
  );
}
