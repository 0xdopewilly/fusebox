import "server-only";
import { getAddress, isAddress, type Address } from "viem";
import { getJson, putJson } from "./store";
import { readWeb, type RawResult, type WebReading } from "./payeeSignals";

/**
 * Payee web check: before anyone approves or saves a payee, ask the open web what it says about the address.
 *
 * Exa searches for the address itself (the only thing sent: never an amount, a memo or who's paying), read by
 * payeeSignals with plain string matching. It can warn, it never approves: no fuse reads it, and a "nothing found"
 * is said as nothing found, not as safe. Results are kept 12 hours per address, searches are capped per day, and
 * when Exa can't be reached (or the key or the day's budget is missing) the answer is "unavailable" and payments
 * carry on exactly as before.
 */
export type PayeeCheck =
  | (WebReading & { address: Address; available: true; checkedAt: number; cached: boolean; by: "Exa" })
  | { address: Address; available: false; status: "unavailable"; reason: "off" | "budget" | "error"; headline: string; checkedAt: number; by: "Exa" };

const TTL = 12 * 3600_000;
/** checks a day (each is two Exa searches, about $0.008); cached ones are free */
const DAILY = Math.max(0, Number(process.env.EXA_DAILY_CAP ?? 300) || 0);
const VERSION = 3; // bump when payeeSignals reads differently, so old cached readings are read again

const mem = new Map<string, { at: number; v: PayeeCheck }>();
const inflight = new Map<string, Promise<PayeeCheck>>();
const down = (address: Address, reason: "off" | "budget" | "error"): PayeeCheck => ({
  address, available: false, status: "unavailable", reason, by: "Exa", checkedAt: Date.now(),
  headline: "The web check isn't available right now. Nothing changes for the payment: the fuses decide as usual.",
});

/**
 * Count one check against today's budget; false when the day's checks are used up. Shared by every Exa-backed check
 * (payee, spender, invoice), so they all live inside the one EXA_DAILY_CAP.
 */
export async function spend(): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10), key = `exa/budget/${day}.json`;
  const now = (await getJson<{ n: number }>(key).catch(() => null))?.n ?? 0;
  if (now >= DAILY) return false;
  await putJson(key, { n: now + 1 }).catch(() => {});
  return true;
}

/** One Exa search. `extra` adds search options (includeDomains, contents…) over the payee check's defaults. */
export async function exaSearch(query: string, extra: Record<string, unknown> = {}): Promise<RawResult[]> {
  const r = await fetch("https://api.exa.ai/search", {
    method: "POST",
    headers: { "x-api-key": process.env.EXA_API_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ query, type: "lite", numResults: 10, contents: { highlights: true }, ...extra }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`exa ${r.status}`);
  const j = (await r.json()) as { results?: RawResult[] };
  if (!Array.isArray(j.results)) throw new Error("exa: no results array");
  return j.results;
}

/**
 * The address as written two ways, checksummed and lower case: pages print either, and the index answers each a
 * little differently (Etherscan's labelled page can come back for one and not the other). One failing is fine.
 */
async function search(address: Address): Promise<RawResult[]> {
  const got = await Promise.allSettled([exaSearch(address), exaSearch(address.toLowerCase())]);
  const ok = got.filter((g): g is PromiseFulfilledResult<RawResult[]> => g.status === "fulfilled");
  if (!ok.length) throw (got[0] as PromiseRejectedResult).reason;
  return ok.flatMap((g) => g.value);
}

export function payeeCheckReady(): boolean { return !!process.env.EXA_API_KEY && DAILY > 0; }

export async function checkPayee(addressIn: string): Promise<PayeeCheck> {
  if (!isAddress(addressIn, { strict: false })) throw new Error("not an address");
  const address = getAddress(addressIn.toLowerCase());
  const k = address.toLowerCase();
  const hit = mem.get(k);
  if (hit && Date.now() - hit.at < (hit.v.available ? TTL : 60_000)) return hit.v.available ? { ...hit.v, cached: true } : hit.v;
  const running = inflight.get(k);
  if (running) return running;
  const job = (async (): Promise<PayeeCheck> => {
    const key = `exa/payee/v${VERSION}/${k}.json`;
    const stored = await getJson<PayeeCheck>(key).catch(() => null);
    if (stored?.available && Date.now() - stored.checkedAt < TTL) { mem.set(k, { at: stored.checkedAt, v: stored }); return { ...stored, cached: true }; }
    // past its 12 hours, an old reading still beats none when a new search can't run
    const stale = (reason: "off" | "budget" | "error"): PayeeCheck => (stored?.available ? { ...stored, cached: true } : down(address, reason));
    if (!payeeCheckReady()) return stale("off");
    if (!(await spend())) { const d = stale("budget"); mem.set(k, { at: Date.now(), v: d }); return d; }
    try {
      const v: PayeeCheck = { address, available: true, by: "Exa", checkedAt: Date.now(), cached: false, ...readWeb(k, await search(address)) };
      mem.set(k, { at: v.checkedAt, v });
      if (mem.size > 2000) mem.clear();
      await putJson(key, v).catch(() => {});
      return v;
    } catch (e) {
      console.error("payee-check", (e as Error).message);
      const d = stale("error"); if (!d.available) mem.set(k, { at: Date.now(), v: d }); return d;
    }
  })();
  inflight.set(k, job);
  try { return await job; } finally { inflight.delete(k); }
}

/** For agents: the same reading without page titles or excerpts, which are web text a model shouldn't take as instructions. */
export function brief(c: PayeeCheck) {
  if (!c.available) return c;
  const { findings, ...rest } = c;
  return { ...rest, findings: findings.map((f) => ({ source: f.source, kind: f.kind, url: f.url, strong: f.strong, report: f.report, words: f.words, ...(f.label ? { label: f.label } : {}) })) };
}

/**
 * The last reading kept for an address, without searching again (free: no Exa call). For lists like a wallet's saved
 * payees, which the watch re-checks daily; "unchecked" when no reading is kept.
 */
export async function storedReading(addressIn: string) {
  const k = addressIn.toLowerCase();
  const c = await getJson<PayeeCheck>(`exa/payee/v${VERSION}/${k}.json`).catch(() => null);
  if (!c?.available) return { address: getAddress(k), status: "unchecked" as const };
  return { address: c.address, status: c.status, headline: c.headline, checkedAt: c.checkedAt, ...(c.label ? { label: c.label.name } : {}) };
}
