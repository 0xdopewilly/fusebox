"use client";
import { useEffect, useState } from "react";
import type { Address, Hash } from "viem";
import { fuseboxTimelockAbi } from "@/lib/abi";
import { DEP } from "@/lib/client-chain";
import type { Atlas } from "@/lib/atlas";
import { describeOp, GRACE, span, type TimelockOp } from "@/lib/timelock";
import { OKLINK, short } from "@/lib/hooks";
import { useLang } from "@/lib/i18n";
import { errZh } from "@/lib/errZh";
import { txError } from "@/lib/txError";
import { useWallet } from "./WalletProvider";
import SpenderCheck from "./SpenderCheck";
import { readCall, toCheck } from "@/lib/callIntent";

const ZERO = "0x0000000000000000000000000000000000000000";
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
/** The addresses a queued wallet call would hand power to: only calls the wallet makes through execute count. */
function powerTo(o: TimelockOp) {
  try { const it = readCall(o.target, o.data); return it.via === "execute" && it.kind !== "transfer" && it.kind !== "none" ? toCheck(it).slice(0, 2) : []; } catch { return []; }
}

/**
 * A wallet owned by a Fusebox owner timelock, in public: who holds it, how long changes wait, and every change queued,
 * with its countdown. The timelock's owner can run a ready change or cancel one; the guardian can cancel and freeze.
 */
export default function TimelockCard({ data }: { data: Atlas }) {
  const tl = data.timelock;
  const { account, write } = useWallet();
  const { t, zh } = useLang();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { const i = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 15_000); return () => clearInterval(i); }, []);
  if (!tl) return null;

  const isOwner = same(account ?? "", tl.owner);
  const isGuardian = tl.guardian !== ZERO && same(account ?? "", tl.guardian);
  const T = { address: tl.address, abi: fuseboxTimelockAbi } as const;
  const act = async (label: string, run: () => Promise<Hash>) => {
    setBusy(true); setStatus(zh ? `${label}：请在钱包中签名…` : `${label}: sign in your wallet…`);
    try { await run(); setStatus(zh ? `${label}：已发送，正在 X Layer 上确认…` : `${label}: sent, confirming on X Layer…`); }
    catch (e) { const m = txError(e); setStatus(`${label}: ${zh ? errZh(m) : m}`); }
    finally { setBusy(false); }
  };
  const ops = [...tl.ops].reverse();
  const waiting = ops.filter((o) => o.state === "queued" && now <= o.eta + GRACE);
  const when = (o: TimelockOp) => {
    if (o.state === "done") return t("Ran", "已执行");
    if (o.state === "cancelled") return t("Cancelled", "已取消");
    if (now > o.eta + GRACE) return t("Expired: it was never run", "已过期：从未执行");
    if (now < o.eta) return t(`Can run in ${span(o.eta - now)}`, `${span(o.eta - now, true)}后可执行`);
    return t("Ready: the owner can run it now", "已就绪：所有者现在可以执行");
  };
  const usdt0 = DEP.usdt0 as Address;

  return (
    <section className="owner tlk" data-b aria-label={t("Owner timelock", "所有者时间锁")}>
      <h2 className="sr">{t("Owner timelock", "所有者时间锁")}</h2>
      <div className="oh m">
        <span className="lime">{t(`Owner timelock · changes wait ${span(tl.delay)}`, `所有者时间锁 · 变更需等待 ${span(tl.delay, true)}`)}</span>
        <span className="mute" role="status">{status || (waiting.length ? t(`${waiting.length} waiting`, `${waiting.length} 项等待中`) : t("nothing waiting", "没有等待中的变更"))}</span>
      </div>
      <div className="oc-row">
        <div>
          <h3>{t("Nothing loosens at once", "不会立即放宽")}</h3>
          <div className="oc-say">{t(
            <>This wallet is owned by a <b>timelock</b>, held by {short(tl.owner)}{tl.guardian !== ZERO ? <> with guardian {short(tl.guardian)}</> : null}. Freezing, pausing, switching an agent off or dropping a payee happen at once. Anything that loosens a fuse or moves money waits here for <b>{span(tl.delay)}</b> where anyone can see it, and the {tl.guardian !== ZERO ? "guardian or the owner" : "owner"} can cancel it. A stolen owner key can&apos;t empty this wallet before someone notices.</>,
            <>这个钱包由一个<b>时间锁</b>持有，时间锁的所有者是 {short(tl.owner)}{tl.guardian !== ZERO ? <>，守护人是 {short(tl.guardian)}</> : null}。冻结、暂停、停用智能体或移除收款方会立即生效。任何放宽保险丝或转出资金的操作，都要先在这里公开等待 <b>{span(tl.delay, true)}</b>，{tl.guardian !== ZERO ? "守护人或所有者" : "所有者"}可以随时取消。即使所有者密钥被盗，也无法在有人察觉之前清空钱包。</>)}</div>
        </div>
        <div className="oc-act">
          {(isOwner || isGuardian) && <button className="btn" disabled={busy || data.paused} onClick={() => act(t("Freeze", "冻结"), () => write({ ...T, functionName: "freeze", args: [data.wallet] }))}>{t("Freeze the wallet now", "立即冻结钱包")}</button>}
          <a className="btn" href={`${OKLINK}/address/${tl.address}`} target="_blank" rel="noreferrer">{t("Timelock on OKLink", "在 OKLink 查看时间锁")} ↗</a>
        </div>
      </div>
      {ops.slice(0, 8).map((o) => {
        const d = describeOp(o, data.wallet, tl.address, usdt0, data.fuses);
        const live = o.state === "queued" && now <= o.eta + GRACE;
        return (
          <div className="oc-row tlk-op" key={o.id} data-state={live ? (now >= o.eta ? "ready" : "waiting") : o.state}>
            <div>
              <h3>{zh ? d.zh : d.en}</h3>
              <div className="oc-say m">#{o.id} · {when(o)}{live ? ` · ${new Date(o.eta * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}</div>
              {/* a waiting call that hands power to another address (an allowance, an operator, a contract): what the web says about it, while it can still be cancelled */}
              {live && powerTo(o).map((sub) => <SpenderCheck key={sub.address} compact address={sub.address} role={sub.role} />)}
            </div>
            <div className="oc-act">
              {live && isOwner && now >= o.eta && <button className="btn lime" disabled={busy} onClick={() => act(t("Run the change", "执行变更"), () => write({ ...T, functionName: "execute", args: [BigInt(o.id)] }))}>{t("Run it", "执行")}</button>}
              {live && (isOwner || isGuardian) && <button className="btn" disabled={busy} onClick={() => act(t("Cancel the change", "取消变更"), () => write({ ...T, functionName: "cancel", args: [BigInt(o.id)] }))}>{t("Cancel", "取消")}</button>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
