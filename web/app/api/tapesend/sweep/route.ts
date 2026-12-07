import { decodeEventLog, getAddress, parseAbiItem, toEventSelector, type Address, type Log } from "viem";
import { client, DEPLOYMENT, IS_FORK, VERSIONS } from "@/lib/chain";
import { cronAuthorized, cronDenied } from "@/lib/cron";
import { announceNewWallet, decisionOf, DECISION_EVENT, type Decision } from "@/lib/telegram";
import { ownedBy, postStops, tsState, TS_READY, type QueuedChange } from "@/lib/tapesend";
import { timelockRoles } from "@/lib/timelockRead";
import { fuseboxTimelockAbi } from "@/lib/abi";
import { getWallet } from "@/lib/atlas";
import index from "@/lib/deployments/mainnet-index.json";
import { readUntil, sweepEnd } from "@/lib/sweepRange";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_SPAN = 18_000; // unindexed blocks per run (about five hours): a late run resumes where the last one stopped, never skips
const STEP = 100; // the public RPCs' getLogs window
const BUDGET_MS = 35_000; // reading stops here, leaving time to post and save inside maxDuration
const CREATED = parseAbiItem("event WalletCreated(address indexed wallet, address indexed owner, address indexed creator, address[] agents)");
const QUEUED = parseAbiItem("event Queued(uint256 indexed id, address indexed target, uint256 value, bytes data, uint64 eta)");

/** A Queued event from a genuine Fusebox owner timelock (made by our factory), with the wallet it is for and its fuses. */
async function queuedChange(l: Log, roles: Map<string, Awaited<ReturnType<typeof timelockRoles>>>): Promise<QueuedChange | null> {
  const tl = getAddress(l.address);
  if (!roles.has(tl)) roles.set(tl, await timelockRoles(tl).catch(() => null));
  const r = roles.get(tl);
  if (!r) return null; // the same event from anyone else's contract
  const { args } = decodeEventLog({ abi: [QUEUED], data: l.data, topics: l.topics });
  // a change already run or cancelled by the time the sweep reads it (a late sweep) isn't news any more
  const now = await client.readContract({ address: tl, abi: fuseboxTimelockAbi, functionName: "op", args: [args.id] }).catch(() => null);
  if (now && now.state !== 1) return null;
  const wallet = (await ownedBy(args.target, tl)) ? args.target : null;
  const fuses = wallet
    ? await Promise.race([getWallet(wallet).then((a) => a.fuses), new Promise<undefined>((ok) => setTimeout(() => ok(undefined), 8_000))]).catch(() => undefined)
    : undefined;
  return { timelock: tl, id: Number(args.id), target: args.target, value: args.value, data: args.data, eta: Number(args.eta), tx: l.transactionHash!, guardian: r.guardian, wallet, fuses };
}

/**
 * Posts every stopped payment of every Fusebox wallet to its TapeSend inbox on X Layer, once, including payments made
 * outside the app; a stop by Two of Three or Lead Approver also goes to each approver's own inbox as a request, and a
 * change queued on a Fusebox owner timelock goes to the wallet's inbox and the guardian's.
 * (The app, SDK and MCP already trigger a post through /api/telegram/notify.) Learns new wallets from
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
    // ?from=<block> (cron-authorized only): read again from an earlier block, e.g. after the index learned a new
    // event. Every alert is claimed once in the store, so nothing already posted is posted twice.
    const again = Number(new URL(req.url).searchParams.get("from") ?? NaN);
    const from = Number.isSafeInteger(again) && again > 0 && again <= head ? again : (st?.block ?? head - 600) + 1;
    if (from > head) return Response.json({ from, head, posted: 0 });
    const end = sweepEnd(from, head, MAX_SPAN);
    const factories = VERSIONS.map((v) => v.factory.toLowerCase());
    const createdTopic = toEventSelector(CREATED);
    // One pass by event rather than by address: a wallet made inside this window has its first payments in the same
    // pass (WalletCreated comes before them), and a run that reaches its time budget saves how far it read.
    const { items: logs, to } = await readUntil(from, end, STEP, started + BUDGET_MS, async (a, b) =>
      (await client.getLogs({ events: [CREATED, DECISION_EVENT, QUEUED], fromBlock: BigInt(a), toBlock: BigInt(b) })) as unknown as Log[]);
    logs.sort((x, y) => Number(x.blockNumber! - y.blockNumber!) || x.logIndex! - y.logIndex!);
    const fresh: Address[] = [];
    const ds: Decision[] = [];
    const queued: QueuedChange[] = [];
    const queuedTopic = toEventSelector(QUEUED);
    const roles = new Map<string, Awaited<ReturnType<typeof timelockRoles>>>();
    for (const l of logs) {
      if (l.topics[0] === queuedTopic) {
        const q = await queuedChange(l, roles).catch((e) => { console.error("timelock queued", (e as Error).message); return null; });
        if (q) queued.push(q);
        continue;
      }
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
    const r = await postStops(ds, queued);
    // keep any wallet the setup wizard registered while this sweep ran (/api/wallets/register)
    for (const w of (await tsState.get())?.wallets ?? []) known.add(w.toLowerCase());
    await tsState.set(to, [...known]);
    return Response.json({ wallets: known.size, newWallets: fresh.length, from, to, end, head, decisions: ds.length, queued: queued.length, ...r }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("tapesend sweep", (e as Error).message);
    return Response.json({ error: "Couldn't reach X Layer just now." }, { status: 503 });
  }
}
