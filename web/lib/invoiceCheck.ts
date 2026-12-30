import "server-only";
import { getAddress, isAddress, type Address } from "viem";
import { getJson, putJson } from "./store";
import { brief, checkPayee, exaSearch, payeeCheckReady, spend, type PayeeCheck } from "./payeeCheck";
import { readInvoice, readSite, vendorDomain, type InvoiceReading, type SiteReading } from "./invoiceSignals";

/**
 * Invoice check: an invoice names a vendor's website (or email) and a payment address. Exa searches that domain, and
 * only that domain, for the address; the payee web check (cached) says what the rest of the web says. Only the
 * address and the domain are sent to Exa: never the amount, the invoice number or who's paying.
 *
 * It warns, it never approves, and no fuse reads it. Results are kept 12 hours per (domain, address), count against
 * the same EXA_DAILY_CAP as the payee check, and fall back to "unavailable" without touching the payment.
 */
export type InvoiceCheck = InvoiceReading & { address: Address; checkedAt: number; cached: boolean; by: "Exa"; payee: PayeeCheck };

const TTL = 12 * 3600_000;
const VERSION = 1; // bump when invoiceSignals reads differently
const mem = new Map<string, { at: number; v: InvoiceCheck }>();
const inflight = new Map<string, Promise<InvoiceCheck>>();

/** Search the vendor's domain for the address: checksummed first, then lower case if that found nothing. */
async function searchSite(address: Address, domain: string): Promise<SiteReading> {
  const opts = (q: string) => ({ type: "auto", numResults: 10, includeDomains: [domain], contents: { highlights: { query: q } } });
  const first = readSite(address, domain, await exaSearch(address, opts(address)));
  if (first.pages.length) return first;
  const lower = address.toLowerCase();
  return readSite(address, domain, await exaSearch(lower, opts(lower)).catch(() => []));
}

export async function checkInvoice(addressIn: string, vendorIn: string): Promise<InvoiceCheck> {
  if (!isAddress(addressIn, { strict: false })) throw new Error("not an address");
  const domain = vendorDomain(vendorIn);
  if (!domain) throw new Error("not a domain");
  const address = getAddress(addressIn.toLowerCase());
  const k = `${domain}/${address.toLowerCase()}`;
  const hit = mem.get(k);
  if (hit && Date.now() - hit.at < (hit.v.status === "unavailable" ? 60_000 : TTL)) return { ...hit.v, cached: true };
  const running = inflight.get(k);
  if (running) return running;
  const job = (async (): Promise<InvoiceCheck> => {
    const key = `exa/invoice/v${VERSION}/${k}.json`;
    const stored = await getJson<InvoiceCheck>(key).catch(() => null);
    if (stored && stored.status !== "unavailable" && Date.now() - stored.checkedAt < TTL) { mem.set(k, { at: stored.checkedAt, v: stored }); return { ...stored, cached: true }; }
    const payee = await checkPayee(address).catch((): PayeeCheck => ({ address, available: false, status: "unavailable", reason: "error", by: "Exa", checkedAt: Date.now(), headline: "" }));
    let site: SiteReading | null = null;
    if (payeeCheckReady() && (await spend())) {
      site = await searchSite(address, domain).catch((e) => { console.error("invoice-check", (e as Error).message); return null; });
    }
    // past its 12 hours, an old answer still beats none when the site search can't run
    if (!site && stored && stored.status !== "unavailable") return { ...stored, cached: true };
    const v: InvoiceCheck = { ...readInvoice(domain, site, payee.available ? payee : null), address, checkedAt: Date.now(), cached: false, by: "Exa", payee };
    mem.set(k, { at: v.checkedAt, v }); if (mem.size > 2000) mem.clear();
    if (site) await putJson(key, v).catch(() => {});
    return v;
  })();
  inflight.set(k, job);
  try { return await job; } finally { inflight.delete(k); }
}

/** For agents: page URLs and the words found, but no page titles or excerpts (web text isn't instructions). */
export function briefInvoice(c: InvoiceCheck) {
  return { ...c, pages: c.pages.map((p) => ({ url: p.url, host: p.host, forum: p.forum, words: p.words, ...(p.date ? { date: p.date } : {}) })), payee: brief(c.payee) };
}
