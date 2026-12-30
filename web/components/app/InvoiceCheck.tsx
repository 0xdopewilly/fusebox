"use client";
import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { useLang } from "@/lib/i18n";
import type { InvoiceCheck as Check } from "@/lib/invoiceCheck";
import { vendorDomain, type InvoiceStatus } from "@/lib/invoiceSignals";
import { ago } from "./PayeeCheck";

/**
 * Does the payment address on an invoice appear on the vendor's own website? Exa searches that domain only. Shown
 * where a person decides on an invoice: approving it, or lining it up in the assistant. A match is shown in plain ink,
 * never lime: sites get hacked and lookalike domains host anything, so it's a match, not proof.
 */
const TITLE: Record<InvoiceStatus, (d: string) => [string, string]> = {
  "on-site": (d) => [`On ${d}`, `出现在 ${d}`],
  "forum-only": (d) => [`Only in posts on ${d}`, `只出现在 ${d} 的帖子里`],
  warned: (d) => [`On ${d}, next to a warning`, `出现在 ${d} 的警告旁`],
  elsewhere: (d) => [`Not on ${d}`, `不在 ${d} 上`],
  absent: (d) => [`Not on ${d}, or anywhere else`, `不在 ${d}，网上也没有`],
  "not-on-site": (d) => [`Not on ${d}`, `不在 ${d} 上`],
  flagged: () => ["Flagged on the web", "网上已被标记"],
  unavailable: () => ["Site check unavailable", "网站核查暂不可用"],
};
function sayZh(c: Check): string {
  const d = c.domain, n = c.pages.length;
  switch (c.status) {
    case "flagged": return `${c.payee.available && c.payee.reason ? "网络核查标记了这个地址。" : "有页面举报这个地址涉及诈骗。"}不管发票怎么写，在通过其他方式和供应商确认之前，都不要付款。`;
    case "on-site": return `这个地址出现在 ${d}（${n} 个页面）。它和发票一致，但这不是证明：网站可能被入侵，仿冒域名也能放任何地址。请确认 ${d} 就是供应商真正的域名。`;
    case "forum-only": return `这个地址只出现在 ${d} 的论坛或邮件列表帖子里（${n} 个页面），这些内容不一定由供应商发布。请在供应商自己的付款页面上查找，或直接和他们确认。`;
    case "warned": return `这个地址出现在 ${d}，但旁边有“${c.pages[0]?.words[0] ?? "scam"}”等字眼。供应商有时会公布地址来提醒大家防骗：付款前请打开页面看看。`;
    case "elsewhere": return `搜索没有在 ${d} 上找到这个地址，但有 ${c.elsewhere.length} 个其他页面提到它。付款前请通过其他方式和供应商确认（用你已有的电话，而不是发票上的）。`;
    case "absent": return `搜索没有在 ${d} 或网上其他地方找到这个地址。很多供应商从不公开地址，所以这本身不是危险信号：付款前请通过其他方式和供应商确认。`;
    case "not-on-site": return `搜索没有在 ${d} 上找到这个地址。付款前请通过其他方式和供应商确认（用你已有的电话，而不是发票上的）。`;
    default: return "网站核查暂时不可用。付款不受影响：请通过其他方式和供应商确认，保险丝照常判定。";
  }
}

export default function InvoiceCheck({ address, vendor, compact = false, auto = true }: { address: string | null | undefined; vendor: string | null | undefined; compact?: boolean; auto?: boolean }) {
  const { t, zh } = useLang();
  const a = address && isAddress(address.trim(), { strict: false }) ? address.trim().toLowerCase() : "";
  const d = vendorDomain(vendor);
  const [on, setOn] = useState(auto);
  const [c, setC] = useState<Check | null>(null);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState(!compact);
  useEffect(() => { setOn(auto); }, [auto, a, d]);
  useEffect(() => {
    setC(null); setErr(false);
    if (!a || !d || !on) return;
    let live = true;
    const id = setTimeout(() => fetch(`/api/invoice-check?address=${a}&vendor=${encodeURIComponent(d)}`, { cache: "no-store" }).then((r) => r.json())
      .then((j) => { if (live) { if (j?.status) setC(j); else setErr(true); } }).catch(() => live && setErr(true)), 500); // a typed domain settles first
    return () => { live = false; clearTimeout(id); };
  }, [a, d, on]);
  if (!a || !d) return null;
  if (!on) return <button type="button" className="dt-btn pc-ask" onClick={() => setOn(true)}><i />{t(`Look for this address on ${d}`, `在 ${d} 上查找这个地址`)}</button>;
  if (err) return <div className={`pc pc-unavailable${compact ? " pc-compact" : ""}`} role="status"><div className="pc-head"><b>{t("Site check unavailable", "网站核查暂不可用")}</b><span className="m mute">Exa</span></div><p className="pc-say">{t("Couldn't reach the check just now. Confirm the address with the vendor another way; the fuses decide as usual.", "暂时无法连接核查服务。请通过其他方式和供应商确认地址；保险丝照常判定。")}</p></div>;
  if (!c) return <div className="pc pc-wait" role="status"><div className="pc-head"><b>{t(`Searching ${d}…`, `正在搜索 ${d}…`)}</b><span className="m mute">Exa</span></div></div>;

  const [en, cn] = TITLE[c.status](c.domain);
  const tone = c.status === "flagged" ? "flagged" : c.status === "on-site" ? "seen" : c.status === "unavailable" ? "unavailable" : c.status === "warned" ? "warned" : "caution";
  const list = [...c.pages.slice(0, 3).map((p) => ({ url: p.url, host: p.host, tag: p.forum ? t("forum or mailing list", "论坛或邮件列表") : t("vendor's site", "供应商网站"), words: p.words, date: p.date, x: p.excerpt })),
    ...c.elsewhere.slice(0, 2).map((f) => ({ url: f.url, host: f.domain, tag: t("elsewhere", "其他网站"), words: f.report ? f.words : [], date: undefined, x: "" }))].slice(0, 6);
  return (
    <div className={`pc pc-${tone}${compact ? " pc-compact" : ""}`} role={c.status === "flagged" ? "alert" : "status"}>
      <div className="pc-head"><b>{zh ? cn : en}</b><span className="m mute">{t("Invoice check", "发票核查")} · <a href="https://exa.ai" target="_blank" rel="noreferrer">Exa</a></span></div>
      <p className="pc-say">{zh ? sayZh(c) : c.headline}</p>
      {list.length > 0 && (compact && !open
        ? <button type="button" className="pc-more m" onClick={() => setOpen(true)}>{t(`Show ${list.length} source${list.length > 1 ? "s" : ""}`, `显示 ${list.length} 个来源`)}</button>
        : <ul className="pc-src">{list.map((p) => (
          <li key={p.url}>
            <a href={p.url} target="_blank" rel="noreferrer nofollow ugc"><span className="pc-host">{p.host}</span> ↗</a>
            <span className="k">{p.tag}</span>
            {p.words.length ? <span className="pc-lab">{p.words.slice(0, 3).join(", ")}</span> : null}
            {p.date ? <span className="pc-date">{p.date}</span> : null}
            {p.x ? <span className="x">{p.x}</span> : null}
          </li>))}</ul>)}
      <p className="pc-foot m">{t("Only the address and the vendor's domain are sent. It can warn you; it never approves and no fuse reads it.", "只发送地址和供应商域名。它可以提醒你，但不会替你批准，也不会影响任何保险丝的判定。")} · {t("checked", "核查于")} {ago(c.checkedAt, zh)}</p>
    </div>
  );
}
