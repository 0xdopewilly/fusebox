import { clean, words, type Finding, type RawResult, type WebReading } from "./payeeSignals.ts";

/**
 * Invoice check, the reading half: does the payment address on an invoice appear on the vendor's own website?
 *
 * The classic invoice scam is a real-looking invoice with the address swapped. The Repeat Guard and payee caps can't
 * see that; the vendor's own site often can. Exa searches the vendor's domain for the address; plain string matching
 * reads the pages (no model, so a page can't argue its way to a verdict).
 *
 * It only ever warns. "Found on the site" is a match, never proof: sites get hacked, and a lookalike domain can host
 * any address. "Not found" isn't proof of a scam either: many vendors never publish an address. Sources always shown.
 */
export type InvoiceStatus = "on-site" | "forum-only" | "warned" | "elsewhere" | "absent" | "not-on-site" | "flagged" | "unavailable";
export interface SitePage {
  url: string; host: string; title: string; excerpt: string;
  /** a forum, mailing list or comment thread: people other than the vendor can post there */
  forum: boolean;
  /** scam words next to the address on that page */
  words: string[];
  date?: string;
}
export interface SiteReading { domain: string; shared: boolean; pages: SitePage[] }
export interface InvoiceReading {
  status: InvoiceStatus;
  domain: string;
  /** anyone can publish on this domain (github.com, medium.com…), so a match there says little */
  shared: boolean;
  pages: SitePage[];
  /** pages off the vendor's domain that mention the address (from the payee web check) */
  elsewhere: Pick<Finding, "url" | "domain" | "source" | "kind" | "report" | "words">[];
  /** the payee web check's status for the same address */
  web: WebReading["status"] | "unavailable";
  headline: string;
}

/** Hosts where anyone can publish under the same domain: a match there isn't the vendor speaking. */
const SHARED = new Set([
  "github.com", "gitlab.com", "bitbucket.org", "medium.com", "substack.com", "x.com", "twitter.com", "reddit.com",
  "facebook.com", "instagram.com", "linkedin.com", "youtube.com", "t.me", "telegram.me", "telegram.org", "discord.com", "discord.gg",
  "notion.site", "notion.so", "google.com", "linktr.ee", "wordpress.com", "blogspot.com", "tumblr.com", "vercel.app",
  "netlify.app", "github.io", "pages.dev", "herokuapp.com", "gitbook.io", "mirror.xyz", "paragraph.xyz", "pastebin.com",
  "etherscan.io", "bscscan.com", "oklink.com", "arkm.com", "debank.com", "chainabuse.com", "npmjs.com", "wikipedia.org",
]);
const FORUM_HOST = /^(?:forums?|community|discuss|discussions?|lists?|groups|boards?|talk|chat)\./;
const FORUM_PATH = /\/(?:t|thread|threads|topic|topics|discussion|discussions|comments?|pipermail|hyperkitty|mailman3?|issues|pull|forum|forums|board|boards)(?:\/|$)/i;

/**
 * The vendor's domain from what an invoice gives: a website ("https://www.kanocotton.com/pay"), an email address
 * ("billing@kanocotton.com") or a bare domain. Lower case, no "www.". Null for anything that isn't a public domain name.
 */
export function vendorDomain(input: string | null | undefined): string | null {
  let s = String(input ?? "").trim().toLowerCase();
  if (!s || s.length > 300) return null;
  if (!s.includes("://") && s.includes("@")) s = s.slice(s.lastIndexOf("@") + 1);
  let host: string;
  try { host = new URL(s.includes("://") ? s : `https://${s}`).hostname; } catch { return null; }
  host = host.replace(/\.$/, "").replace(/^www\./, "");
  if (!host || host.length > 253 || !host.includes(".") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  if (/^\d+(\.\d+){3}$/.test(host) || host.includes(":") || host.startsWith("[")) return null;
  const labels = host.split(".");
  if (!labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return null;
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(labels[labels.length - 1])) return null;
  return host;
}

export const isShared = (domain: string) => SHARED.has(domain);
const onDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

function hostOf(url: string): { h: string; p: string } | null {
  try { const u = new URL(url); if (u.protocol !== "https:" && u.protocol !== "http:") return null; return { h: u.hostname.toLowerCase().replace(/^www\./, ""), p: u.pathname }; } catch { return null; }
}

/** Read a search of the vendor's domain. Only pages on that domain that contain the address count. */
export function readSite(addressIn: string, domain: string, results: RawResult[]): SiteReading {
  const address = addressIn.toLowerCase();
  const seen = new Set<string>();
  const pages: SitePage[] = [];
  for (const r of results ?? []) {
    if (!r || typeof r.url !== "string") continue;
    const where = hostOf(r.url);
    if (!where || !onDomain(where.h, domain) || seen.has(r.url)) continue;
    const title = clean(typeof r.title === "string" ? r.title : "", 200);
    const body = clean([...(r.highlights ?? []), (r as { text?: string }).text ?? ""].filter((x) => typeof x === "string").join(" … "), 20000);
    const low = `${r.url} ${title} ${body}`.toLowerCase();
    if (!low.includes(address)) continue;
    seen.add(r.url);
    const at = body.toLowerCase().indexOf(address);
    const near = at >= 0 ? body.slice(Math.max(0, at - 300), at + 342) : title;
    const start = Math.max(0, at - 90);
    const excerpt = at >= 0 ? (start > 0 ? "…" : "") + body.slice(start, start + 240).trim() + (start + 240 < body.length ? "…" : "") : title;
    pages.push({
      url: r.url, host: where.h, title, excerpt,
      forum: FORUM_HOST.test(where.h) || FORUM_PATH.test(where.p),
      words: words(near).slice(0, 4),
      ...(r.publishedDate ? { date: String(r.publishedDate).slice(0, 10) } : {}),
    });
  }
  // the vendor's own pages first, then forums; clean ones before warned ones
  pages.sort((a, b) => Number(a.forum) - Number(b.forum) || Number(a.words.length > 0) - Number(b.words.length > 0));
  return { domain, shared: isShared(domain), pages: pages.slice(0, 6) };
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/**
 * Put the site search and the payee web check together into one answer. `site` null: the site search couldn't run.
 * `web` null: the payee web check couldn't run (then nothing is said about the rest of the web).
 */
export function readInvoice(domain: string, site: SiteReading | null, web: WebReading | null): InvoiceReading {
  const shared = isShared(domain);
  const pages = site?.pages ?? [];
  const elsewhere = (web?.findings ?? []).filter((f) => !onDomain(f.domain, domain)).slice(0, 5).map((f) => ({ url: f.url, domain: f.domain, source: f.source, kind: f.kind, report: f.report, words: f.words }));
  const webStatus = web ? web.status : "unavailable";
  const sharedNote = shared ? ` Anyone can publish on ${domain}, so a match there says little about who wrote it.` : "";
  const nameNote = web?.status === "named" && web.label ? ` ${web.label.source} calls this address "${web.label.name}": check that's the vendor on the invoice.` : "";
  const cautionNote = web?.status === "caution" ? ` Elsewhere, ${n(web.reports, "page")} name this address next to scam words; open the sources.` : "";
  const base = { domain, shared, pages, elsewhere, web: webStatus } as const;

  if (web?.status === "flagged") {
    return { ...base, status: "flagged", headline: `Flagged: ${web.reason ?? "pages report this address in scams."} Whatever the invoice says, don't pay it until you've confirmed the address with the vendor another way.${pages.length ? ` It does appear on ${domain}, which can mean their site or account was compromised.` : ""}` };
  }
  if (!site) return { ...base, status: "unavailable", headline: `The site check isn't available right now. Nothing changes for the payment: confirm the address with the vendor another way, and the fuses decide as usual.` };

  const official = pages.filter((p) => !p.forum && !p.words.length);
  const forums = pages.filter((p) => p.forum && !p.words.length);
  const warned = pages.filter((p) => p.words.length);
  if (official.length) {
    return { ...base, status: "on-site", headline: `This address appears on ${domain} (${n(official.length, "page")}). That matches the invoice, but it isn't proof: sites get hacked, and a lookalike domain can host any address. Check ${domain} is the vendor's real domain.${nameNote}${sharedNote}${cautionNote}` };
  }
  if (forums.length) {
    return { ...base, status: "forum-only", headline: `This address appears on ${domain} only in forum or mailing-list posts (${n(forums.length, "page")}), which people other than the vendor can write. Look for it on the vendor's own payment page, or confirm it with them.${nameNote}${sharedNote}${cautionNote}` };
  }
  if (warned.length) {
    return { ...base, status: "warned", headline: `This address appears on ${domain}, but next to words like "${warned[0].words[0]}". Vendors sometimes post an address to warn people about it: open the page before you pay.${sharedNote}` };
  }
  if (!web) return { ...base, status: "not-on-site", headline: `No page on ${domain} that the search can find shows this address. Confirm it with the vendor another way (a number you already have, not one on the invoice) before you pay.` };
  if (elsewhere.length) {
    return { ...base, status: "elsewhere", headline: `No page on ${domain} that the search can find shows this address, though ${n(elsewhere.length, "other page")} ${elsewhere.length === 1 ? "mentions" : "mention"} it. Confirm it with the vendor another way (a number you already have, not one on the invoice) before you pay.${nameNote}${cautionNote}` };
  }
  return { ...base, status: "absent", headline: `No page on ${domain}, or anywhere else the search can find, shows this address. Many vendors never publish one, so that alone isn't a red flag: confirm it with the vendor another way before you pay.` };
}

/** The first domain-looking word in a memo ("Invoice INV-7798, kanocotton.com"), for an automatic check. */
export function domainInMemo(memo: string | null | undefined): string | null {
  const m = String(memo ?? "").match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:\/[^\s,;]*)?|[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,24}/i);
  if (!m) return null;
  const d = vendorDomain(m[0]);
  // "invoice.pdf" is a file name, not a website
  return d && !FILE_EXT.test(d) ? d : null;
}
const FILE_EXT = /\.(?:pdf|png|jpe?g|gif|webp|svg|docx?|xlsx?|csv|txt|zip|json|html?|js|ts|md|xml|eml|msg)$/;
