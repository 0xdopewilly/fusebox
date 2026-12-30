"use client";
import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { useLang } from "@/lib/i18n";
import type { SpenderCheck as Check, CallCheck } from "@/lib/spenderCheck";
import type { Role } from "@/lib/callIntent";
import { RISK_TEXT as RISK_EN, type SpenderRisk } from "@/lib/spenderSignals";
import { ago, Source } from "./PayeeCheck";

/**
 * What the open web says about an address that's about to get power over a wallet's tokens: a spender, an operator,
 * a contract being called. Searched with Exa (the payee check's search and cache), plus X Layer's answer to "is it a
 * contract". Warns in red or amber, never in lime: it can't say a spender is safe, and no fuse reads it.
 */
const RISK_ZH: Record<SpenderRisk, string> = {
  unlimited: "这是无限额度：在有人撤销之前，对方可以拿走钱包里这种代币的全部余额，包括以后收到的。",
  "wallet-spender": "在 X Layer 上，这个被授权方是普通钱包，不是合约。应用通过合约获取授权；授权给个人钱包，意味着一个人可以随时转走这些代币。",
  "unknown-contract": "盗币者每次行动都会部署新合约，所以网上没人提到的合约值得多看一眼。",
  "operator-all": "全部授权会交出整个合集的每一件物品，包括以后收到的。",
  "not-deployed": "这个地址在 X Layer 上没有合约，调用它不会执行任何合约逻辑。",
};
const ROLE: Record<Role, [string, string]> = { spender: ["spender", "被授权方"], operator: ["operator", "操作方"], contract: ["contract", "合约"], recipient: ["recipient", "收款方"] };

function leadZh(c: Check): string {
  const L = c.web.available ? c.web.label : undefined, r = ROLE[c.role][1];
  if (c.status === "unavailable") return c.risks.length ? "网络核查暂时不可用，下面只是链上信息。" : "网络核查暂时不可用。没有任何变化：按你知道的情况决定。";
  if (c.status === "flagged") return `${L?.bad ? `${L.source} 将这个地址标记为“${L.name}”。` : "有页面举报这个地址涉及诈骗。"}除非你确切知道原因，否则不要授权给这个${r}。`;
  if (c.status === "named") return `${L!.source} 称它为“${L!.name}”。有名称不代表可靠：请确认这就是你要用的${c.role === "contract" ? "合约" : "应用"}。`;
  if (c.status === "caution") return `有页面在诈骗相关字眼旁提到这个${r}。授权前请打开看看：页面可能指的是盗币者、受害者，或假合约旁边的真合约。`;
  if (c.status === "seen") return `有页面提到这个${r}，都没有举报它。这不代表它就是它声称的那样。`;
  return `网上没有页面提到这个${r}。`;
}

function Card({ c, compact, call }: { c: Check; compact: boolean; call?: string }) {
  const { t, zh } = useLang();
  const [open, setOpen] = useState(!compact);
  const r = ROLE[c.role];
  const title = c.status === "unavailable" ? t("Web check unavailable", "网络核查暂不可用")
    : c.status === "flagged" ? t(`Flagged ${r[0]}`, `已被标记的${r[1]}`)
    : c.status === "caution" ? t("Named on pages about scams", "出现在诈骗相关页面")
    : c.status === "named" ? t(`Known as “${c.web.available ? c.web.label?.name : ""}”`, `名称：“${c.web.available ? c.web.label?.name : ""}”`)
    : c.status === "seen" ? t("On the web, nothing reported", "网上有记录，未见举报")
    : t(`A ${r[0]} nobody writes about`, `网上没人提到的${r[1]}`);
  const tone = c.status === "flagged" ? "flagged" : c.status === "caution" || c.risks.length ? "caution" : c.status;
  const sources = c.web.available ? c.web.findings.filter((f, i, all) => all.findIndex((x) => x.domain === f.domain) === i).slice(0, 5) : [];
  return (
    <div className={`pc pc-${tone}${compact ? " pc-compact" : ""}`} role={c.status === "flagged" ? "alert" : "status"}>
      <div className="pc-head"><b>{title}</b><span className="m mute">{t(`${r[0]} check`, `${r[1]}核查`)} · <a href="https://exa.ai" target="_blank" rel="noreferrer">Exa</a></span></div>
      {call && <p className="pc-call">{call}</p>}
      <p className="pc-say">{zh ? leadZh(c) : c.lead}</p>
      {c.risks.length > 0 && <ul className="pc-risk">{c.risks.map((k) => <li key={k}>{zh ? RISK_ZH[k] : RISK_EN[k]}</li>)}</ul>}
      {sources.length > 0 && (compact && !open
        ? <button type="button" className="pc-more m" onClick={() => setOpen(true)}>{t(`Show ${sources.length} source${sources.length > 1 ? "s" : ""}`, `显示 ${sources.length} 个来源`)}</button>
        : <ul className="pc-src">{sources.map((f) => <Source key={f.url} f={f} />)}</ul>)}
      <p className="pc-foot m">{t("Only the address goes to Exa; X Layer says whether it's a contract. It can warn you; it never approves and no fuse reads it.", "只把地址发给 Exa；X Layer 告诉我们它是不是合约。它可以提醒你，但不会替你批准，也不会影响任何保险丝的判定。")}{c.web.available ? ` · ${t("checked", "核查于")} ${ago(c.web.checkedAt, zh)}` : ""}</p>
    </div>
  );
}

const Wait = () => { const { t } = useLang(); return <div className="pc pc-wait" role="status"><div className="pc-head"><b>{t("Checking the web…", "正在网上核查…")}</b><span className="m mute">Exa</span></div></div>; };

/** One address in one role. */
export default function SpenderCheck({ address, role = "spender", compact = false, auto = true }: { address: string | null | undefined; role?: Role; compact?: boolean; auto?: boolean }) {
  const { t } = useLang();
  const a = address && isAddress(address.trim(), { strict: false }) ? address.trim().toLowerCase() : "";
  const [on, setOn] = useState(auto);
  const [c, setC] = useState<Check | null>(null);
  useEffect(() => { setOn(auto); }, [auto, a]);
  useEffect(() => {
    setC(null);
    if (!a || !on) return;
    let live = true;
    const id = setTimeout(() => fetch(`/api/spender-check?address=${a}&role=${role}`, { cache: "no-store" }).then((r) => r.json()).then((j) => live && j?.status && setC(j)).catch(() => {}), 350);
    return () => { live = false; clearTimeout(id); };
  }, [a, on, role]);
  if (!a) return null;
  if (!on) return <button type="button" className="dt-btn pc-ask" onClick={() => setOn(true)}><i />{t(`Check this ${ROLE[role][0]} on the web`, `在网上核查这个${ROLE[role][1]}`)}</button>;
  return c ? <Card c={c} compact={compact} /> : <Wait />;
}

/** A whole call (target + calldata) or an EIP-712 request: decoded, then each address it hands power to. */
export function CallCheckView({ target, data, typedData, compact = false }: { target?: string; data?: string; typedData?: unknown; compact?: boolean }) {
  const { t } = useLang();
  const [c, setC] = useState<CallCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = JSON.stringify([target, data, typedData]);
  useEffect(() => {
    setC(null); setErr(null);
    if (typedData === undefined && !(target && isAddress(target, { strict: false }))) return;
    let live = true;
    fetch("/api/spender-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(typedData !== undefined ? { typedData } : { target, data: data || "0x" }), cache: "no-store" })
      .then((r) => r.json()).then((j) => { if (!live) return; if (j?.call) setC(j); else setErr(j?.error ?? "error"); }).catch(() => live && setErr("unreachable"));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p className="hint2 red">{err === "unreachable" ? t("Couldn't reach the check just now.", "暂时无法连接核查服务。") : err}</p>;
  if (typedData === undefined && !target) return null;
  if (!c) return <Wait />;
  if (!c.checks.length) return <div className={`pc${compact ? " pc-compact" : ""}`} role="status"><div className="pc-head"><b>{t("Nothing to check", "没有需要核查的地址")}</b><span className="m mute">Exa</span></div><p className="pc-call">{c.call.en}</p><p className="pc-say">{c.headline}</p></div>;
  return <>{c.checks.map((s, i) => <Card key={`${s.address}-${s.role}`} c={s} compact={compact} call={i === 0 ? c.call.en : undefined} />)}</>;
}

/**
 * For approvers and owners about to sign something outside Fusebox: paste a spender address, a contract call
 * (target + calldata) or an EIP-712 signature request, and see who it hands power to and what the web says.
 */
export function CallCheckTool() {
  const { t } = useLang();
  const [mode, setMode] = useState<"address" | "call" | "typed">("address");
  const [addr, setAddr] = useState(""), [target, setTarget] = useState(""), [data, setData] = useState(""), [typed, setTyped] = useState("");
  const [ask, setAsk] = useState<{ k: number; target?: string; data?: string; typedData?: unknown; address?: string } | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const go = () => {
    setBad(null);
    if (mode === "address") { if (!isAddress(addr.trim(), { strict: false })) return setBad(t("Paste the spender's address (0x…).", "请粘贴被授权方地址（0x…）。")); return setAsk({ k: Date.now(), address: addr.trim() }); }
    if (mode === "call") {
      if (!isAddress(target.trim(), { strict: false })) return setBad(t("Paste the contract the call goes to (0x…).", "请粘贴调用的合约地址（0x…）。"));
      if (!/^0x([0-9a-fA-F]{2})*$/.test(data.trim() || "0x")) return setBad(t("Calldata is 0x followed by hex.", "调用数据应为 0x 开头的十六进制。"));
      return setAsk({ k: Date.now(), target: target.trim(), data: data.trim() || "0x" });
    }
    try { setAsk({ k: Date.now(), typedData: JSON.parse(typed) }); } catch { setBad(t("That isn't JSON. Paste the whole signature request your wallet shows (EIP-712).", "这不是 JSON。请粘贴钱包显示的完整签名请求（EIP-712）。")); }
  };
  return (
    <div className="pc-tool">
      <div className="pc-modes" role="tablist">
        {([["address", t("Spender address", "被授权方地址")], ["call", t("Contract call", "合约调用")], ["typed", t("Signature request", "签名请求")]] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? "on" : ""} onClick={() => { setMode(k); setAsk(null); setBad(null); }}>{l}</button>))}
      </div>
      {mode === "address" && <div className="field"><label>{t("Spender, operator or contract", "被授权方、操作方或合约")}</label><input aria-label={t("Spender address", "被授权方地址")} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x…" spellCheck={false} /></div>}
      {mode === "call" && <>
        <div className="field"><label>{t("Contract (to)", "合约（to）")}</label><input aria-label={t("Contract address", "合约地址")} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="0x…" spellCheck={false} /></div>
        <div className="field"><label>{t("Calldata (data)", "调用数据（data）")}</label><textarea aria-label={t("Calldata", "调用数据")} value={data} onChange={(e) => setData(e.target.value)} placeholder="0x095ea7b3…" spellCheck={false} /></div>
      </>}
      {mode === "typed" && <div className="field"><label>{t("EIP-712 request (JSON)", "EIP-712 请求（JSON）")}</label><textarea aria-label={t("Signature request", "签名请求")} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder='{"primaryType":"Permit","domain":{…},"message":{…}}' spellCheck={false} /></div>}
      <div><button type="button" className="btn" onClick={go}>{t("Check before I sign", "签名前核查")}</button></div>
      {bad && <p className="hint2 red" role="alert">{bad}</p>}
      {ask && (ask.address ? <SpenderCheck key={ask.k} address={ask.address} /> : <CallCheckView key={ask.k} target={ask.target} data={ask.data} typedData={ask.typedData} />)}
    </div>
  );
}
