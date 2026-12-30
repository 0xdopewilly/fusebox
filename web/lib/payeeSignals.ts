/**
 * Payee web check, the reading half: given what a web search returned for an address, say what the web says about it.
 *
 * Plain string matching, no model, so a page can't talk its way to a verdict. Only pages that contain the address
 * count. The strongest evidence is a curated label from a block explorer or intel source (Etherscan's "Inferno
 * Drainer", Arkham's "Ronin Bridge Exploiter"), an explorer's own phishing warning, or a sanctions list. Next come
 * pages whose title reports the address. Body text alone never raises a flag: scam-warning articles name real
 * addresses too (USD₮'s own contract sits on help pages about fake tokens), and checker sites print "scam" and
 * "sanctions" on every address they list.
 *
 * Whatever it finds, it only ever warns. It never says an address is safe, and it never changes what a fuse decides.
 */

export type WebStatus = "flagged" | "caution" | "named" | "seen" | "unknown";
export type SourceKind = "explorer" | "intel" | "sanctions" | "community" | "research" | "page";
export interface RawResult { url: string; title?: string | null; highlights?: string[] | null; publishedDate?: string | null }
export interface Finding {
  url: string; domain: string; source: string; kind: SourceKind;
  title: string; excerpt: string; words: string[];
  /** the name an explorer or intel source gives the address */
  label?: string;
  /** a label with scam words, an explorer warning, or a sanctions entry */
  strong: boolean;
  /** reports the address (strong, or a title that names it next to scam words, or a scam database) */
  report: boolean;
  /** an explorer's own "reported for phishing" warning is on the page */
  warning?: boolean;
  date?: string;
}
export interface WebReading {
  status: WebStatus;
  label?: { name: string; source: string; bad: boolean };
  findings: Finding[];
  /** pages that contain the address */
  pages: number;
  /** of those, pages that report it */
  reports: number;
  headline: string;
  /** for flagged: the one-sentence reason, e.g. 'Etherscan labels this address "Inferno Drainer".' */
  reason?: string;
}

/** Words that report an address. Letters can't touch either side, so "Fake_Phishing" counts and "hackathon" doesn't. */
const BAD = /(?<![a-z])(phish(?:ing|ed|er|ers)?|scam(?:med|mer|mers|s)?|drainer|exploit(?:er|ers)?|hack(?:er|ers|ed)?|heist|stolen|theft|thief|fraud(?:ulent|ster|sters)?|ponzi|rug ?pull(?:ed|er)?|ransomware|launder(?:ing|ed|er)?|sanction(?:ed|s)?|ofac|blacklist(?:ed)?|blocklist(?:ed)?|malicious|attacker|compromised|lazarus)(?![a-z])/gi;
/** What Etherscan and its family print on an address users reported. */
const EXPLORER_WARNING = /there are reports that this address (?:was|has been) used in an? |reported (?:for|as) (?:phishing|a scam|scam)/i;

const SOURCES: { match: (host: string, path: string) => boolean; name: string; kind: SourceKind }[] = [
  { match: (h) => h === "etherscan.io", name: "Etherscan", kind: "explorer" },
  { match: (h) => h.endsWith(".etherscan.io"), name: "Etherscan", kind: "explorer" },
  { match: (h) => h === "bscscan.com", name: "BscScan", kind: "explorer" },
  { match: (h) => h === "basescan.org", name: "BaseScan", kind: "explorer" },
  { match: (h) => h === "arbiscan.io", name: "Arbiscan", kind: "explorer" },
  { match: (h) => h === "polygonscan.com", name: "PolygonScan", kind: "explorer" },
  { match: (h) => h === "lineascan.build", name: "LineaScan", kind: "explorer" },
  { match: (h) => h === "scrollscan.com", name: "ScrollScan", kind: "explorer" },
  { match: (h) => h === "blastscan.io", name: "BlastScan", kind: "explorer" },
  { match: (h) => h === "ftmscan.com", name: "FTMScan", kind: "explorer" },
  { match: (h) => h === "sonicscan.org", name: "SonicScan", kind: "explorer" },
  { match: (h) => h === "oklink.com", name: "OKLink", kind: "explorer" },
  { match: (h) => h === "arkm.com" || h === "intel.arkm.com" || h === "platform.arkhamintelligence.com", name: "Arkham", kind: "intel" },
  { match: (h) => h === "opensanctions.org", name: "OpenSanctions", kind: "sanctions" },
  { match: (h) => h === "sanctionssearch.ofac.treas.gov" || h === "ofac.treasury.gov" || h === "home.treasury.gov", name: "US Treasury (OFAC)", kind: "sanctions" },
  { match: (h) => h === "chainabuse.com", name: "Chainabuse", kind: "community" },
  { match: (h, p) => h === "github.com" && /^\/scamsniffer\//i.test(p), name: "ScamSniffer", kind: "community" },
  { match: (h) => h === "scamsniffer.io", name: "ScamSniffer", kind: "community" },
  { match: (h) => h === "cryptoscamdb.org", name: "CryptoScamDB", kind: "community" },
  { match: (h) => h === "slowmist.com" || h === "slowmist.medium.com", name: "SlowMist", kind: "research" },
  { match: (h) => h === "certik.com", name: "CertiK", kind: "research" },
  { match: (h) => h === "peckshield.com", name: "PeckShield", kind: "research" },
  { match: (h) => h === "chainalysis.com", name: "Chainalysis", kind: "research" },
  { match: (h) => h === "elliptic.co", name: "Elliptic", kind: "research" },
  { match: (h) => h === "trmlabs.com", name: "TRM Labs", kind: "research" },
  { match: (h) => h === "research.checkpoint.com", name: "Check Point Research", kind: "research" },
  { match: (h) => h === "rekt.news", name: "rekt.news", kind: "research" },
  { match: (h) => h === "forta.org", name: "Forta", kind: "research" },
];
/** Fusebox's own pages name demo payees next to the word "scam" (that's the product): they never raise a flag. */
const OWN = (h: string, p: string) => h === "usefusebox.com" || h === "www.usefusebox.com" || h === "fusebox-xlayer.vercel.app" || (h === "github.com" && /^\/0xdopewilly\/fusebox/i.test(p)) || h === "npmjs.com" && /fusebox/i.test(p);

/** Explorer page titles that carry no label: "Address: 0x… | Etherscan", "ERC-20 Token | Address: …". */
const NO_LABEL = /^(?:address|contract|token|tokens|transactions?|internal transactions?|erc-?\d+ tokens?|token tracker|x layer|ethereum|0x[0-9a-f])/i;

function host(url: string): { h: string; p: string } | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { h: u.hostname.toLowerCase().replace(/^www\./, ""), p: u.pathname };
  } catch { return null; }
}

export const words = (s: string) => [...new Set([...s.matchAll(BAD)].map((m) => m[1].toLowerCase().replace(/\s+/g, " ")))];
/** Web text, made safe to show: no markup, no control characters, one line. */
export const clean = (s: string, max = 400) => s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/[#*`>]+|\|(?:\s*\|)+|-{3,}|={3,}/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** A label as an explorer prints it: letters, digits and a little punctuation, short. */
const cleanLabel = (s: string) => clean(s, 200).replace(/[^\p{L}\p{N} :._()&'/+-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80);

function labelFrom(kind: SourceKind, title: string): string | undefined {
  const segs = title.split(/\s+\|\s+/);
  if (kind === "explorer") {
    if (segs.length >= 2 && /^address\b/i.test(segs[1]) && !NO_LABEL.test(segs[0])) return cleanLabel(segs[0]) || undefined;
    return undefined;
  }
  if (kind === "intel") {
    const s = segs[0].replace(/\s*\((?:0x[0-9a-f.…]+)[^)]*\)\s*$/i, "");
    if (!s || /^0x[0-9a-f]/i.test(s) || /^(?:profiler|address|wallet|search)\b/i.test(s)) return undefined;
    return cleanLabel(s) || undefined;
  }
  return undefined;
}

/** The part of a page worth showing: around the first scam word for a report, around the address otherwise. */
function excerptOf(text: string, address: string, report: boolean): string {
  const t = clean(text, 4000), low = t.toLowerCase();
  BAD.lastIndex = 0;
  const bad = report ? low.search(BAD) : -1;
  const at = bad >= 0 ? bad : low.indexOf(address);
  const start = Math.max(0, (at >= 0 ? at : 0) - 90);
  const out = t.slice(start, start + 240).trim();
  return (start > 0 ? "…" : "") + out + (start + 240 < t.length ? "…" : "");
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** Read a search's results for one address. `address` is any case; only pages that contain it count. */
export function readWeb(addressIn: string, results: RawResult[]): WebReading {
  const address = addressIn.toLowerCase();
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const r of results ?? []) {
    if (!r || typeof r.url !== "string") continue;
    const where = host(r.url);
    if (!where || seen.has(r.url)) continue;
    const rawTitle = typeof r.title === "string" ? r.title : "";
    const title = clean(rawTitle, 200);
    const body = (r.highlights ?? []).filter((x) => typeof x === "string").join(" … ");
    if (!`${r.url} ${title} ${body}`.toLowerCase().includes(address)) continue;
    seen.add(r.url);
    const src = SOURCES.find((s) => s.match(where.h, where.p));
    const own = OWN(where.h, where.p);
    const kind: SourceKind = own ? "page" : src?.kind ?? "page";
    const label = own ? undefined : labelFrom(kind, rawTitle);
    const titleWords = /\?/.test(title) ? [] : words(title); // "Is 0x… malicious?" is a checker's template, not a report
    const bodyWords = words(clean(body, 4000));
    const all = [...new Set([...titleWords, ...bodyWords])];
    const labelBad = !!label && words(label).length > 0;
    const warning = !own && kind === "explorer" && EXPLORER_WARNING.test(body);
    const strong = !own && (
      ((kind === "explorer" || kind === "intel") && (labelBad || titleWords.length > 0)) ||
      warning ||
      kind === "sanctions"
    );
    const report = !own && (strong || titleWords.length > 0 || kind === "community" || (kind === "research" && all.length > 0));
    findings.push({
      url: r.url, domain: where.h, source: src?.name ?? where.h, kind, title, excerpt: excerptOf(body || title, address, report),
      words: (report ? all : []).slice(0, 6), ...(label ? { label } : {}), strong, report, ...(warning ? { warning } : {}),
      ...(r.publishedDate ? { date: String(r.publishedDate).slice(0, 10) } : {}),
    });
  }
  const rank = (f: Finding) => (f.strong ? 0 : f.report ? 1 : f.label ? 2 : 3);
  findings.sort((a, b) => rank(a) - rank(b));
  const labelled = findings.filter((f) => f.label);
  const badLabel = labelled.find((f) => f.strong && words(f.label!).length > 0);
  const pick = badLabel ?? labelled.find((f) => f.kind === "explorer") ?? labelled[0];
  const label = pick ? { name: pick.label!, source: pick.source, bad: !!badLabel } : undefined;
  const strong = findings.filter((f) => f.strong);
  const reports = findings.filter((f) => f.report).length;
  const status: WebStatus = strong.length ? "flagged" : label ? "named" : reports ? "caution" : findings.length ? "seen" : "unknown";

  let headline: string, reason: string | undefined;
  if (status === "flagged") {
    const s = strong[0];
    reason = label?.bad ? `${label.source} labels this address "${label.name}".`
      : s.kind === "sanctions" ? `This address is on a sanctions list (${s.source}).`
      : s.warning ? `${s.source} warns this address was reported for a scam.`
      : `${s.source} names this address next to "${s.words[0] ?? "scam"}".`;
    headline = `Flagged: ${reason} ${n(reports, "page")} report it. Don't approve a payment to it unless you know exactly why.`;
  } else if (status === "named") {
    headline = `${label!.source} calls this address "${label!.name}".${reports ? ` It also appears on ${n(reports, "page")} about scams; open them to see in what role.` : ""} A name isn't a guarantee: check it's who you meant to pay.`;
  } else if (status === "caution") {
    const w = findings.find((f) => f.report)?.words[0] ?? "scam";
    headline = `${n(reports, "page")} name this address next to words like "${w}". Open them before you approve: a page can name the scammer, the victim, or the real address next to a fake.`;
  } else if (status === "seen") {
    headline = `${n(findings.length, "page")} mention this address and none report it. That isn't proof it's safe.`;
  } else {
    headline = "No web page mentions this address. That's normal for a new address, and for a new scam too.";
  }
  return { status, ...(label ? { label } : {}), findings: findings.slice(0, 8), pages: findings.length, reports, headline, ...(reason ? { reason } : {}) };
}
