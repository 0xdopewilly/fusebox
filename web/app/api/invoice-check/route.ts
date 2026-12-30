import { isAddress } from "viem";
import { ipKey } from "@/lib/clientIp";
import { briefInvoice, checkInvoice } from "@/lib/invoiceCheck";
import { vendorDomain } from "@/lib/invoiceSignals";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, OPTIONS" };

const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now(), w = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (w.length >= 12) return false;
  w.push(now); hits.set(ip, w); if (hits.size > 5000) hits.clear();
  return true;
}

/**
 * GET /api/invoice-check?address=0x…&vendor=kanocotton.com  Does the invoice's payment address appear on the vendor's
 * own website? Searched with Exa on that domain only. Advisory: it can warn, it never approves, no fuse reads it.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const a = (sp.get("address") ?? "").trim(), vendor = (sp.get("vendor") ?? "").trim();
  if (!a && !vendor) return Response.json({
    about: "Invoice check: does the payment address on an invoice appear on the vendor's own website? Exa searches that domain only; the payee web check says what the rest of the web says. Only the address and the domain are sent. Found on the site is a match, not proof (sites get hacked, lookalike domains host anything); not found isn't proof of a scam (many vendors never publish one). It never says safe and never changes what a fuse decides.",
    get: "/api/invoice-check?address=0x…&vendor=<website, email or domain>  (add &brief=1 to leave out page titles and excerpts, e.g. for an agent's context)",
    statuses: { "on-site": "the address is on a page of the vendor's domain", "forum-only": "only in forum or mailing-list posts on that domain, which others can write", warned: "on the vendor's domain but next to scam words", elsewhere: "not on the vendor's domain; other pages mention it", absent: "not on the vendor's domain or anywhere else the search finds", "not-on-site": "not on the vendor's domain (the wider web check couldn't run)", flagged: "the payee web check flags the address", unavailable: "the site search couldn't run; nothing changes" },
  }, { headers: CORS });
  if (!isAddress(a, { strict: false })) return Response.json({ error: "Pass ?address=0x… (the payment address on the invoice)." }, { status: 400, headers: CORS });
  if (!vendorDomain(vendor)) return Response.json({ error: "Pass ?vendor= the vendor's website, email address or domain (like kanocotton.com)." }, { status: 400, headers: CORS });
  if (!allow(ipKey(req))) return Response.json({ error: "Twelve invoice checks a minute is the limit. Try again shortly." }, { status: 429, headers: CORS });
  const c = await checkInvoice(a, vendor);
  return Response.json(sp.get("brief") === "1" ? briefInvoice(c) : c, { headers: { ...CORS, "cache-control": "no-store" } });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
