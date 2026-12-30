import { getAddress, isAddress } from "viem";
import { ipKey } from "@/lib/clientIp";
import { brief, checkPayee, storedReading } from "@/lib/payeeCheck";
import { isContract } from "@/lib/spenderCheck";

export const dynamic = "force-dynamic";
export const maxDuration = 20;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, OPTIONS" };

const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now(), w = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (w.length >= 20) return false;
  w.push(now); hits.set(ip, w); if (hits.size > 5000) hits.clear();
  return true;
}

/**
 * GET /api/payee-check?address=0x…  What the open web says about a payee, searched with Exa. Advisory only: it can
 * warn, it never approves, and no fuse reads it. Add &brief=1 (agents) to leave out page titles and excerpts.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams, a = (sp.get("address") ?? "").trim();
  // ?stored=0x…,0x… : the last kept readings of up to 50 addresses (a wallet's saved payees), no new search
  const stored = sp.get("stored");
  if (stored !== null) {
    const list = [...new Set(stored.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))];
    if (!list.length || list.length > 50 || !list.every((x) => isAddress(x, { strict: false }))) return Response.json({ error: "Pass ?stored= with 1 to 50 addresses, comma separated." }, { status: 400, headers: CORS });
    if (!allow(ipKey(req))) return Response.json({ error: "Twenty checks a minute is the limit. Try again shortly." }, { status: 429, headers: CORS });
    return Response.json({ readings: await Promise.all(list.map(storedReading)) }, { headers: { ...CORS, "cache-control": "no-store" } });
  }
  if (!a) return Response.json({
    about: "Payee web check: what the open web says about an address before you pay it, searched with Exa. Only the address is sent. It can warn (flagged, caution); it never says safe and never changes what a fuse decides.",
    get: "/api/payee-check?address=0x…  (add &brief=1 to leave out page titles and excerpts, e.g. for an agent's context)",
    stored: "/api/payee-check?stored=0x…,0x…  the last kept readings of up to 50 addresses, without searching again (saved payees are re-checked daily)",
    statuses: { flagged: "an explorer or intel label with scam words, an explorer's phishing warning, or a sanctions list", caution: "pages name the address next to scam words", named: "an explorer or intel source gives it a name, and nothing flags it", seen: "pages mention it, none report it", unknown: "no page mentions it", unavailable: "the check couldn't run; nothing changes" },
  }, { headers: CORS });
  if (!isAddress(a, { strict: false })) return Response.json({ error: "Pass ?address=0x… (an EVM address)." }, { status: 400, headers: CORS });
  if (!allow(ipKey(req))) return Response.json({ error: "Twenty checks a minute is the limit. Try again shortly." }, { status: 429, headers: CORS });
  // is the payee a contract on X Layer? Paying one runs its code (the spender check's chain read, cached an hour)
  const [c, contract] = await Promise.all([checkPayee(a), isContract(getAddress(a.toLowerCase()))]);
  return Response.json({ ...(sp.get("brief") === "1" ? brief(c) : c), contract }, { headers: { ...CORS, "cache-control": "no-store" } });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
