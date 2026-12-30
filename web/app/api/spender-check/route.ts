import { isAddress } from "viem";
import { ipKey } from "@/lib/clientIp";
import { briefCall, briefSpender, checkCall, checkSpender } from "@/lib/spenderCheck";
import type { Role } from "@/lib/callIntent";

export const dynamic = "force-dynamic";
export const maxDuration = 25;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
const ROLES: Role[] = ["spender", "operator", "contract"];

const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now(), w = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (w.length >= 20) return false;
  w.push(now); hits.set(ip, w); if (hits.size > 5000) hits.clear();
  return true;
}
const bad = (error: string, status = 400) => Response.json({ error }, { status, headers: CORS });
const ok = (body: unknown) => Response.json(body, { headers: { ...CORS, "cache-control": "no-store" } });

const ABOUT = {
  about: "Spender check: before an approval, an approval for all, a permit or a contract call, what the open web says about the address that would get the power (searched with Exa), and whether it's a contract on X Layer. Only the address is sent to Exa. It can warn (flagged, caution, plus risks like an unlimited allowance or a plain wallet as spender); it never says safe and never changes what a fuse decides.",
  get: ["/api/spender-check?address=0x…&role=spender|operator|contract", "/api/spender-check?target=0x…&data=0x…  (decodes approve, increaseAllowance, setApprovalForAll, Permit2 approve, permit, transfer, and unwraps a Fusebox wallet's execute or a timelock's queue)"],
  post: "/api/spender-check  {\"target\":\"0x…\",\"data\":\"0x…\"} or {\"typedData\":{…EIP-712…}} for a signature request (Permit, PermitSingle, PermitBatch, PermitTransferFrom)",
  brief: "add &brief=1 (or \"brief\":true) to leave out page titles and excerpts, e.g. for an agent's context",
  statuses: { flagged: "an explorer or intel label with scam words, an explorer's phishing warning, or a sanctions list", caution: "pages name the address next to scam words", named: "an explorer or intel source gives it a name, and nothing flags it", seen: "pages mention it, none report it", unknown: "no page mentions it", unavailable: "the web check couldn't run; risks from the chain still show" },
  risks: { unlimited: "the allowance never runs out", "wallet-spender": "the spender is a plain wallet, not a contract", "unknown-contract": "a contract no web page mentions", "operator-all": "approval for all covers every item, now and later", "not-deployed": "no contract at the called address on X Layer" },
};

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const address = (sp.get("address") ?? "").trim(), target = (sp.get("target") ?? "").trim();
  if (!address && !target) return Response.json(ABOUT, { headers: CORS });
  if (!allow(ipKey(req))) return bad("Twenty checks a minute is the limit. Try again shortly.", 429);
  const short = sp.get("brief") === "1";
  if (address) {
    if (!isAddress(address, { strict: false })) return bad("Pass ?address=0x… (an EVM address).");
    const role = (sp.get("role") ?? "spender") as Role;
    if (!ROLES.includes(role)) return bad("role is spender, operator or contract.");
    const c = await checkSpender(address, role);
    return ok(short ? briefSpender(c) : c);
  }
  if (!isAddress(target, { strict: false })) return bad("Pass ?target=0x… (the contract the call goes to).");
  const data = (sp.get("data") ?? "0x").trim();
  if (!/^0x([0-9a-fA-F]{2})*$/.test(data) || data.length > 20_000) return bad("data must be 0x-prefixed hex calldata (under 10 KB).");
  const c = await checkCall({ target, data });
  return ok(short ? briefCall(c) : c);
}

export async function POST(req: Request) {
  if (!allow(ipKey(req))) return bad("Twenty checks a minute is the limit. Try again shortly.", 429);
  const raw = await req.text();
  if (raw.length > 30_000) return bad("Keep the request under 30 KB.");
  let b: { target?: unknown; data?: unknown; typedData?: unknown; brief?: unknown } = {};
  try { b = JSON.parse(raw); } catch { return bad("Send JSON: {\"target\":\"0x…\",\"data\":\"0x…\"} or {\"typedData\":{…}}."); }
  const short = b.brief === true || new URL(req.url).searchParams.get("brief") === "1";
  let typed = b.typedData;
  if (typeof typed === "string") { try { typed = JSON.parse(typed); } catch { return bad("typedData must be EIP-712 JSON."); } }
  if (typed !== undefined) {
    if (!typed || typeof typed !== "object") return bad("typedData must be EIP-712 JSON.");
    const c = await checkCall({ typedData: typed });
    return ok(short ? briefCall(c) : c);
  }
  const target = String(b.target ?? ""), data = String(b.data ?? "0x");
  if (!isAddress(target, { strict: false })) return bad("Pass target: the contract the call goes to (0x…).");
  if (!/^0x([0-9a-fA-F]{2})*$/.test(data)) return bad("data must be 0x-prefixed hex calldata.");
  const c = await checkCall({ target, data });
  return ok(short ? briefCall(c) : c);
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
