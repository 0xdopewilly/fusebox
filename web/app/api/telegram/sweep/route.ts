import { client } from "@/lib/chain";
import { cronAuthorized, cronDenied } from "@/lib/cron";
import { announce, decisionsBetween, followedWallets, sweepState, TG_READY } from "@/lib/telegram";
import { sweepEnd } from "@/lib/sweepRange";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_SPAN = 18_000; // blocks per run (about five hours): a late run resumes where the last one stopped, never skips
const BUDGET_MS = 35_000; // reading stops here, leaving time to announce and save inside maxDuration

/**
 * Catches decisions nobody announced through notify (an agent paying with its own code): reads the followed wallets'
 * Decision events since the last sweep and announces each once. Run every 10 minutes by a GitHub workflow; safe any time.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return cronDenied();
  if (!TG_READY) return Response.json({ ready: false });
  const started = Date.now();
  try {
    const head = Number(await client.getBlockNumber());
    const wallets = await followedWallets();
    const last = (await sweepState.get())?.block ?? head - 600;
    const from = last + 1;
    if (!wallets.length || from > head) { await sweepState.set(head); return Response.json({ wallets: wallets.length, from, head, sent: 0 }); }
    const end = sweepEnd(from, head, MAX_SPAN);
    const { ds: found, to } = await decisionsBetween(wallets, from, end, started + BUDGET_MS);
    const ds = found.sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);
    let sent = 0;
    for (const d of ds) sent += await announce(d);
    await sweepState.set(to);
    return Response.json({ wallets: wallets.length, from, to, head, decisions: ds.length, sent }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("tg sweep", (e as Error).message);
    return Response.json({ error: "Couldn't reach X Layer just now." }, { status: 503 });
  }
}
