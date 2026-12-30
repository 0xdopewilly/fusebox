import { ipKey } from "@/lib/clientIp";
import { getAddress, isAddress } from "viem";
import { assistantMode, runAssistant, type AssistantContext, type Turn } from "@/lib/assistant";
import { checkPayee } from "@/lib/payeeCheck";
import { checkSpender } from "@/lib/spenderCheck";
import { checkInvoice } from "@/lib/invoiceCheck";
import { domainInMemo } from "@/lib/invoiceSignals";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// a chat is a few messages a minute; this keeps a public endpoint from burning the model's credits
const hits = new Map<string, number[]>();
function allow(ip: string) {
  const now = Date.now(), w = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (w.length >= 12) return false;
  w.push(now); hits.set(ip, w);
  if (hits.size > 5000) hits.clear();
  return true;
}

export function GET() {
  return Response.json(assistantMode());
}

/** One chat turn for the Fusebox assistant: a reply, or a proposed payment the browser checks and the owner confirms. */
export async function POST(req: Request) {
  const ip = ipKey(req);
  if (!allow(ip)) return Response.json({ error: "That's a lot of messages in a minute. Give it a moment." }, { status: 429 });
  let body: { message?: unknown; history?: unknown; context?: Record<string, unknown> } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const message = String(body.message ?? "").trim();
  if (!message) return Response.json({ error: "Say who to pay and how much." }, { status: 400 });
  if (message.length > 1000) return Response.json({ error: "Keep it under 1,000 characters." }, { status: 400 });
  const c = body.context ?? {};
  if (!isAddress(String(c.wallet ?? ""), { strict: false })) return Response.json({ error: "Pick a wallet first." }, { status: 400 });
  const ctx: AssistantContext = {
    wallet: getAddress(String(c.wallet).toLowerCase()),
    balance: String(Number(c.balance) || 0),
    payees: (Array.isArray(c.payees) ? c.payees : []).slice(0, 50).flatMap((p: { address?: string; label?: string }) => (p && isAddress(String(p.address ?? ""), { strict: false }) ? [{ address: getAddress(String(p.address).toLowerCase()), label: p.label ? String(p.label).slice(0, 40) : undefined }] : [])),
    fuses: (Array.isArray(c.fuses) ? c.fuses : []).slice(0, 8).map((f: { name?: string; limit?: string }) => ({ name: String(f?.name ?? "").slice(0, 40), limit: f?.limit ? String(f.limit).slice(0, 80) : undefined })),
  };
  const history: Turn[] = (Array.isArray(body.history) ? body.history : []).slice(-6).flatMap((t: { role?: string; text?: string }) => (t && (t.role === "user" || t.role === "assistant") ? [{ role: t.role, text: String(t.text ?? "").slice(0, 1000) }] : []));
  // "Approve 0x… to spend my USD₮0", "give this contract an allowance": the assistant only pays through the fuses, it
  // never signs an allowance or a contract call. It says so, and checks the address first (Exa + X Layer), so the
  // owner learns what the web says about it before signing anything anywhere. A flagged one gets a firm no.
  const power = powerAsk(message);
  if (power) {
    const sc = await checkSpender(power.address, power.role).catch(() => null);
    const what = power.role === "operator" ? "make it an operator of your collection" : power.role === "contract" ? "call it" : "give it an allowance";
    const reply = sc?.status === "flagged"
      ? `I won't help with this one. ${sc.reason ?? "The web check found reports of this address in scams."} Don't ${what} unless you know exactly why.`
      : `I can't sign allowances or contract calls: I only line up payments your fuses check. Before you ${what} anywhere, here's what I found: ${sc ? sc.lead : "the check couldn't run just now."}${sc?.risks.length ? " See the warnings below." : ""}`;
    return Response.json({ mode: "scripted", reply, spender: { address: power.address, role: power.role }, ...(sc?.status === "flagged" ? { refused: { to: power.address, status: "flagged" } } : {}) }, { headers: { "cache-control": "no-store" } });
  }
  const out = await runAssistant(message, history, ctx);
  // Before a payment is lined up, ask the web about the payee (Exa). It can only make the assistant stricter: a
  // flagged payee gets no proposal, whatever the model said. Anything else goes ahead, and the card shows what it found.
  if (out.pay) {
    const web = await checkPayee(out.pay.to).catch(() => null);
    if (web?.available && web.status === "flagged") {
      const to = out.pay.to;
      return Response.json({ mode: out.mode, model: out.model, reply: `I won't line this one up. ${web.reason ?? "The web check found reports of this address in scams."} If you know this payee, confirm the address with them another way first.`, refused: { to, status: web.status } }, { headers: { "cache-control": "no-store" } });
    }
    // an invoice that names its vendor's site or email ("pay 0x… 40, invoice from kanocotton.com"): is the address on
    // that site? It only warns: the card shows what it found, the fuses still decide.
    const vendor = domainInMemo(message);
    const inv = vendor ? await checkInvoice(out.pay.to, vendor).catch(() => null) : null;
    return Response.json({ ...out, web: web?.available ? web.status : "unavailable", ...(vendor ? { invoice: { vendor, status: inv?.status ?? "unavailable" } } : {}) }, { headers: { "cache-control": "no-store" } });
  }
  return Response.json(out, { headers: { "cache-control": "no-store" } });
}

/** Words that ask for an allowance, an operator or a contract call, next to a full address. */
const ALLOW = /\b(allowances?|to spend|spend (?:my|our|the|your|all)|spending (?:limit|cap|approval)|set ?approval ?for ?all|approval for all|permit2?|unlimited approval|token approval|approve (?:0x[0-9a-f]{40}|it|them|this contract|the contract|the router|the spender))\b/i;
const OPERATOR = /\b(set ?approval ?for ?all|approval for all|operator)\b/i;
const CALL = /\b(call|interact with|connect to|sign (?:a|the) (?:transaction|tx) (?:for|to)) (?:the |this |that )?(?:contract|router|dapp)\b/i;
function powerAsk(m: string): { address: string; role: "spender" | "operator" | "contract" } | null {
  const addr = (m.match(/0x[0-9a-fA-F]{40}/) ?? [])[0];
  if (!addr) return null;
  if (ALLOW.test(m)) return { address: addr, role: OPERATOR.test(m) ? "operator" : "spender" };
  if (CALL.test(m)) return { address: addr, role: "contract" };
  return null;
}
