"use client";
import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { useLang } from "@/lib/i18n";
import type { PayeeCheck as Check } from "@/lib/payeeCheck";
import type { Finding, SourceKind } from "@/lib/payeeSignals";

/**
 * What the open web says about a payee, searched with Exa, shown where a person decides: approving a payment, saving
 * a payee. Only the address is sent (a stopped payment is already public on X Layer; a saved payee is about to be).
 * It warns in red or amber and never in lime: a web check can't say an address is safe, and no fuse reads it.
 */
export const KIND: Record<SourceKind, [string, string]> = {
  explorer: ["Explorer", "浏览器"], intel: ["Intel", "情报"], sanctions: ["Sanctions", "制裁"],
  community: ["Scam report", "诈骗举报"], research: ["Security research", "安全研究"], page: ["Web page", "网页"],
};

function sayZh(c: Check): string {
  if (!c.available) return "网络核查暂时不可用。付款不受影响：保险丝照常判定。";
  const s = c.findings.find((f) => f.strong), L = c.label;
  if (c.status === "flagged") {
    const lead = L?.bad ? `${L.source} 将这个地址标记为“${L.name}”。` : s?.kind === "sanctions" ? `这个地址在制裁名单上（${s.source}）。` : s?.warning ? `${s.source} 提示这个地址曾被举报诈骗。` : `${s?.source ?? "一个来源"} 在诈骗相关内容中提到这个地址。`;
    return `${lead}有 ${c.reports} 个页面举报它。除非你确切知道原因，否则不要批准付给它的款项。`;
  }
  if (c.status === "named") return `${L!.source} 称这个地址为“${L!.name}”。${c.reports ? `它也出现在 ${c.reports} 个诈骗相关页面中，请打开查看它是什么角色。` : ""}有名称不代表可靠：请确认这就是你要付款的对象。`;
  if (c.status === "caution") return `${c.reports} 个页面在“${c.findings.find((f) => f.report)?.words[0] ?? "scam"}”等字眼旁提到这个地址。批准前请打开看看：页面可能指的是骗子、受害者，或假地址旁边的真地址。`;
  if (c.status === "seen") return `${c.pages} 个页面提到这个地址，都没有举报它。这不代表它安全。`;
  return "网上没有页面提到这个地址。新地址通常如此，新的诈骗地址也一样。";
}

export const ago = (t: number, zh: boolean) => { const s = Math.max(0, (Date.now() - t) / 1000); return zh ? (s < 90 ? "刚刚" : s < 5400 ? `${Math.round(s / 60)} 分钟前` : `${Math.round(s / 3600)} 小时前`) : s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };

export function Source({ f }: { f: Finding }) {
  const { t, zh } = useLang();
  return (
    <li>
      <a href={f.url} target="_blank" rel="noreferrer nofollow ugc">{f.source} ↗</a>
      <span className="k">{zh ? KIND[f.kind][1] : KIND[f.kind][0]}</span>
      {f.label ? <span className="pc-lab">“{f.label}”</span> : f.words.length ? <span className="pc-lab">{f.words.slice(0, 3).join(", ")}</span> : null}
      {f.date ? <span className="k">{t(`published ${f.date}`, `发布于 ${f.date}`)}</span> : null}
      {/* quotes only from pages that report the address, never from a page that merely mentions it */}
      {f.report && !f.label && f.excerpt ? <span className="x">{f.excerpt}</span> : null}
    </li>
  );
}

export default function PayeeCheck({ address, compact = false, auto = true }: { address: string | null | undefined; compact?: boolean; auto?: boolean }) {
  const { t, zh } = useLang();
  const valid = !!address && isAddress(address.trim(), { strict: false });
  const a = valid ? address!.trim().toLowerCase() : "";
  const [on, setOn] = useState(auto);
  const [c, setC] = useState<(Check & { contract?: boolean | null }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(!compact);
  useEffect(() => { setOn(auto); }, [auto, a]);
  useEffect(() => {
    setC(null);
    if (!a || !on) return;
    let live = true;
    setBusy(true);
    const id = setTimeout(() => {
      fetch(`/api/payee-check?address=${a}`, { cache: "no-store" }).then((r) => r.json())
        .then((j) => { if (live) setC(j && j.status ? j : { address: a, available: false, status: "unavailable", reason: "error", headline: "", checkedAt: Date.now(), by: "Exa" } as Check); })
        .catch(() => live && setC({ address: a, available: false, status: "unavailable", reason: "error", headline: "", checkedAt: Date.now(), by: "Exa" } as Check))
        .finally(() => live && setBusy(false));
    }, 350); // typed addresses settle first
    return () => { live = false; clearTimeout(id); };
  }, [a, on]);

  if (!a) return null;
  if (!on) return <button type="button" className="dt-btn pc-ask" onClick={() => setOn(true)}><i />{t("Check this payee on the web", "在网上核查这个收款方")}</button>;
  if (busy || !c) return <div className="pc pc-wait" role="status"><div className="pc-head"><b>{t("Checking the web…", "正在网上核查…")}</b><span className="m mute">Exa</span></div></div>;

  const title = !c.available ? t("Web check unavailable", "网络核查暂不可用")
    : c.status === "flagged" ? t("Flagged on the web", "网上已被标记")
    : c.status === "caution" ? t("Named on pages about scams", "出现在诈骗相关页面")
    : c.status === "named" ? t(`Known as “${c.label!.name}”`, `名称：“${c.label!.name}”`)
    : c.status === "seen" ? t("On the web, nothing reported", "网上有记录，未见举报")
    : t("Not on the web yet", "网上还没有记录");
  const say = zh ? sayZh(c) : c.available ? c.headline.replace(/^Flagged: /, "") : "The web check isn't available right now. Nothing changes for the payment: the fuses decide as usual.";
  // one line per site: an explorer often has two pages for the same address
  const sources = c.available ? c.findings.filter((f, i, all) => all.findIndex((x) => x.domain === f.domain) === i).slice(0, 5) : [];

  return (
    <div className={`pc pc-${c.status}${compact ? " pc-compact" : ""}`} role={c.status === "flagged" ? "alert" : "status"}>
      <div className="pc-head"><b>{title}</b><span className="m mute">{t("Web check", "网络核查")} · <a href="https://exa.ai" target="_blank" rel="noreferrer">Exa</a></span></div>
      <p className="pc-say">{say}</p>
      {c.contract === true && <ul className="pc-risk"><li>{t(
        c.available && c.status === "unknown" ? "This payee is a contract on X Layer, and no web page mentions it. Money sent to a contract does whatever its code says, and drainers deploy fresh contracts for each campaign." : "This payee is a contract on X Layer, not a person's wallet. Money sent to a contract does whatever its code says: check it's the contract you meant to pay.",
        c.available && c.status === "unknown" ? "这个收款方是 X Layer 上的合约，网上没有任何页面提到它。转给合约的钱会按它的代码处理，而盗币者每次行动都会部署新合约。" : "这个收款方是 X Layer 上的合约，不是个人钱包。转给合约的钱会按它的代码处理：请确认这就是你要付款的合约。")}</li></ul>}
      {sources.length > 0 && (compact && !open
        ? <button type="button" className="pc-more m" onClick={() => setOpen(true)}>{t(`Show ${sources.length} source${sources.length > 1 ? "s" : ""}`, `显示 ${sources.length} 个来源`)}</button>
        : <ul className="pc-src">{sources.map((f) => <Source key={f.url} f={f} />)}</ul>)}
      <p className="pc-foot m">{t("Only the address is sent. It can warn you; it never approves and no fuse reads it.", "只发送地址。它可以提醒你，但不会替你批准，也不会影响任何保险丝的判定。")}{c.available ? ` · ${t("checked", "核查于")} ${ago(c.checkedAt, zh)}` : ""}</p>
    </div>
  );
}
