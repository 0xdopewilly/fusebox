import { getAddress, parseAbiItem, toEventSelector, type Address, type Log } from "viem";
import { client, DEPLOYMENT, IS_FORK, VERSIONS } from "@/lib/chain";
import { cronAuthorized, cronDenied } from "@/lib/cron";
import { announceNewWallet, decisionOf, DECISION_EVENT, type Decision } from "@/lib/telegram";
import { postStops, tsState, TS_READY } from "@/lib/tapesend";
import index from "@/lib/deployments/mainnet-index.json";
import { readUntil, sweepEnd } from "@/lib/sweepRange";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_SPAN = 18_000; // unindexed blocks per run (about five hours): a late run resumes where the last one stopped, never skips
const STEP = 100; // the public RPCs' getLogs window
const BUDGET_MS = 35_000; // reading stops here, leaving time to post and save inside maxDuration
const CREATED = parseAbiItem("event WalletCreated(address indexed wallet, address indexed owner, address indexed creator, address[] agents)");

/**
 * Posts every stopped payment of every Fusebox wallet to its TapeSend inbox on X Layer, once, including payments made
 * outside the app (the app, SDK and MCP already trigger a post through /api/telegram/notify). Learns new wallets from
 * the factories' WalletCreated events, and tells /newwallets Telegram chats about each one. Run every 10 minutes by the alerts workflow; safe any time.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return cronDenied();
  if (!TS_READY) return Response.json({ ready: false });
  const started = Date.now();
  try {
    const head = Number(await client.getBlockNumber());
    const st = await tsState.get();
    const known = new Set<string>((st?.wallets ?? [DEPLOYMENT.atlas, ...(IS_FORK ? [] : (index as { wallets?: string[] }).wallets ?? [])]).map((w) => w.toLowerCase()));
    const from = (st?.block ?? head - 600) + 1;
    if (from > head) return Response.json({ from, head, posted: 0 });
    const end = sweepEnd(from, head, MAX_SPAN);
    const factories = VERSIONS.map((v) => v.factory.toLowerCase());
    const createdTopic = toEventSelector(CREATED);
    // One pass by event rather than by address: a wallet made inside this window has its first payments in the same
    // pass (WalletCreated comes before them), and a run that reaches its time budget saves how far it read.
    const { items: logs, to } = await readUntil(from, end, STEP, started + BUDGET_MS, async (a, b) =>
      (await client.getLogs({ events: [CREATED, DECISION_EVENT], fromBlock: BigInt(a), toBlock: BigInt(b) })) as unknown as Log[]);
    logs.sort((x, y) => Number(x.blockNumber! - y.blockNumber!) || x.logIndex! - y.logIndex!);
    const fresh: Address[] = [];
    const ds: Decision[] = [];
    for (const l of logs) {
      if (l.topics[0] === createdTopic) {
        if (!factories.includes(l.address.toLowerCase())) continue; // the same event from anyone else's contract
        const w = `0x${l.topics[1]!.slice(26)}`.toLowerCase();
        if (!known.has(w)) {
          known.add(w); fresh.push(getAddress(w));
          const v = VERSIONS.find((x) => x.factory.toLowerCase() === l.address.toLowerCase())?.tag ?? "v2";
          await announceNewWallet({ wallet: getAddress(w), owner: getAddress(`0x${l.topics[2]!.slice(26)}`), tx: l.transactionHash!, version: v }).catch((e) => console.error("new wallet tg", (e as Error).message));
        }
        continue;
      }
      const d = decisionOf(l); // only Fusebox wallets' decisions: any other contract's look-alike event is ignored
      if (d && known.has(d.wallet.toLowerCase())) ds.push(d);
    }
    const r = await postStops(ds);
    // keep any wallet the setup wizard registered while this sweep ran (/api/wallets/register)
    for (const w of (await tsState.get())?.wallets ?? []) known.add(w.toLowerCase());
    await tsState.set(to, [...known]);
    return Response.json({ wallets: known.size, newWallets: fresh.length, from, to, end, head, decisions: ds.length, ...r }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("tapesend sweep", (e as Error).message);
    return Response.json({ error: "Couldn't reach X Layer just now." }, { status: 503 });
  }
}
