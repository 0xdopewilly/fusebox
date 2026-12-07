import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import { isFuseboxWallet } from "@/lib/atlas";
import { relay, relayInfo, RelayRefused, type RelayRequest } from "@/lib/relay";
import { postStops, TS_READY } from "@/lib/tapesend";
import { announce, APP, decisionsInTx, TG_READY } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Gasless agents. GET (?signer=0x…) → the relay's address, the EIP-712 domain and types to sign, the signer's next
 * nonce and today's limits. POST a signed payment (or freeze) → Fusebox submits it to FuseboxRelay and pays the gas;
 * the wallet's fuses decide it as usual. Anyone can submit the same signature to the relay themselves instead.
 */
export async function GET(req: Request) {
  const s = new URL(req.url).searchParams.get("signer") ?? "";
  try {
    return Response.json(await relayInfo(isAddress(s) ? getAddress(s) : undefined), { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Couldn't reach X Layer just now." }, { status: 503 });
  }
}

const addr = (v: unknown): Address | null => (typeof v === "string" && isAddress(v) ? getAddress(v) : null);
const big = (v: unknown): bigint | null => { try { return typeof v === "string" || typeof v === "number" ? BigInt(v) : null; } catch { return null; } };

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = b?.kind === "freeze" ? "freeze" : "pay";
  const wallet = addr(b?.wallet), signer = addr(b?.signer), deadline = big(b?.deadline);
  const signature = typeof b?.signature === "string" && isHex(b.signature) && b.signature.length >= 132 ? (b.signature as Hex) : null;
  if (!wallet || !signer || deadline === null || !signature)
    return Response.json({ error: "Send { kind, wallet, signer, deadline, signature } (and token, to, amount, memo for a payment). GET this route for the EIP-712 domain and types." }, { status: 400 });
  let r: RelayRequest;
  if (kind === "pay") {
    const token = addr(b?.token), to = addr(b?.to), amount = big(b?.amount);
    const memo = typeof b?.memo === "string" ? b.memo : "";
    if (!token || !to || amount === null || amount <= 0n) return Response.json({ error: "A payment needs token, to and amount (in the token's base units, as a string)." }, { status: 400 });
    r = { kind, wallet, token, to, amount, memo, signer, deadline, signature };
  } else r = { kind, wallet, signer, deadline, signature };
  if (!(await isFuseboxWallet(wallet).catch(() => false))) return Response.json({ error: "That isn't a Fusebox wallet." }, { status: 404 });

  try {
    const out = await relay(r);
    // the same alerts as any payment: Telegram followers, and a stop posted to the wallet's TapeSend inbox
    if (kind === "pay" && (TG_READY || TS_READY)) {
      const ds = await decisionsInTx(out.tx).catch(() => []);
      if (TG_READY) for (const d of ds) await announce(d).catch(() => 0);
      if (TS_READY) await postStops(ds).catch((e) => console.error("relay tapesend", (e as Error).message));
    }
    return Response.json({ ...out, explorer: `${APP}/app/explorer/tx/${out.tx}` }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof RelayRefused) return Response.json({ error: e.message, code: e.code }, { status: e.status });
    console.error("relay", (e as Error).message);
    return Response.json({ error: "Couldn't relay it just now." }, { status: 502 });
  }
}
