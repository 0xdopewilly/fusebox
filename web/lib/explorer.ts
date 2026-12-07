import "server-only";
import { controllersOf } from "./timelockRead";
import { unstable_cache } from "next/cache";
import { decodeEventLog, formatUnits, type Address, type Hex } from "viem";
import { fuseboxLogs, TOPIC } from "./logs";
import { client, DEPLOYMENT, RPC, V2 } from "./chain";
import { fuseboxWalletAbi } from "./abi";
import { getMarket } from "./market";
import { STATUS, type FuseStatus } from "./atlas";

/**
 * Fusebox's own explorer: every payment decision from every Fusebox wallet, read from the Decision events the
 * wallets emit on X Layer. Each event carries, per fuse, the exact input bits the wallet gave the circuit and the
 * output bits the TapeOut processor answered, so any decision can be re-run against the processor and checked.
 */
export interface ExFuse { fuseId: number; status: FuseStatus; input: Hex; output: Hex }
export interface ExDecision {
  wallet: Address; version: "v1" | "v2"; id: number; block: number; time: number; tx: Hex; logIndex: number;
  agent: Address; to: Address; token: Address; amount: string; usdt0: boolean; allowed: boolean; fuses: ExFuse[]; fee: string; memo: string;
}
export interface ExCircuit {
  fuseId: number; name: string; circuitId: number; processor: Address; socket: number; gates: number; nState: number; nIn: number;
  decisions: number; stopped: number; lifetimeEarned: string; original: boolean; netlistHash: Hex;
}
export interface ExWallet { address: Address; version: "v1" | "v2"; block: number; decisions: number; stopped: number; /** owned by the Fusebox team: a demo or test wallet */ team: boolean }
export interface Explorer {
  block: number; time: number;
  wallets: ExWallet[]; decisions: ExDecision[]; circuits: ExCircuit[];
  totals: { wallets: number; outside: number; decisions: number; paid: number; stopped: number; volume: string; fees: string; designers: string; protocolBps: number };
}

const cachedBlockTime = unstable_cache(async (b: number) => Number((await client.getBlock({ blockNumber: BigInt(b) })).timestamp), ["fusebox-blocktime", RPC], { revalidate: false });
const blockTime = new Map<number, number>();

let cached: { at: number; data: Explorer } | null = null;
let inflight: Promise<Explorer> | null = null;

/** Fresh for 10 s. After that the last answer is served at once while a rebuild runs (up to 5 min old, then it waits). */
export async function getExplorer(): Promise<Explorer> {
  const age = cached ? Date.now() - cached.at : Infinity;
  if (cached && age < 10_000) return cached.data;
  if (!inflight) {
    inflight = build().then((d) => { cached = { at: Date.now(), data: d }; return d; }).finally(() => { inflight = null; });
    inflight.catch(() => {}); // a failed background refresh keeps the last answer; a waiting caller still sees the error
  }
  if (cached && age < 300_000) return cached.data;
  return inflight;
}

async function build(): Promise<Explorer> {
  const head = await client.getBlock();
  const [logs, market] = await Promise.all([fuseboxLogs(Number(head.number)), getMarket()]);
  const v2Factory = V2.factory.toLowerCase();
  const wallets = new Map<string, ExWallet>([[DEPLOYMENT.atlas.toLowerCase(), { address: DEPLOYMENT.atlas, version: "v1", block: DEPLOYMENT.block, decisions: 0, stopped: 0, team: true }]]);
  for (const l of logs) {
    if (l.topics[0] !== TOPIC.walletCreated || !l.topics[1]) continue;
    const w = ("0x" + l.topics[1].slice(26)).toLowerCase();
    wallets.set(w, { address: w as Address, version: l.address.toLowerCase() === v2Factory ? "v2" : "v1", block: l.blockNumber, decisions: 0, stopped: 0, team: true });
  }
  // who owns each wallet: the team's demo and test wallets are labelled as such, everything else is an outside wallet
  const team = DEPLOYMENT.owner.toLowerCase();
  // a wallet under an owner timelock counts as its timelock owner's
  const owners = await controllersOf(await Promise.all([...wallets.values()].map((w) => (client.readContract({ address: w.address, abi: fuseboxWalletAbi, functionName: "owner" }) as Promise<Address>).catch(() => null))));
  [...wallets.values()].forEach((w, i) => { w.team = !owners[i] || (owners[i] as string).toLowerCase() === team; });
  const dlogs = logs.filter((l) => l.topics[0] === TOPIC.decision && wallets.has(l.address.toLowerCase()));
  // three at a time: the client batches parallel reads, and X Layer's public RPCs refuse big batches (drpc: 3)
  const need = [...new Set(dlogs.map((l) => l.blockNumber))].filter((b) => !blockTime.has(b));
  for (let i = 0; i < need.length; i += 3) await Promise.all(need.slice(i, i + 3).map(async (b) => blockTime.set(b, await cachedBlockTime(b))));

  const usdt0 = DEPLOYMENT.usdt0.toLowerCase();
  const stoppedBy = new Map<number, number>();
  const decisions: ExDecision[] = [];
  let volume = 0n, fees = 0n;
  for (const l of dlogs) {
    let ev;
    try { ev = decodeEventLog({ abi: fuseboxWalletAbi, eventName: "Decision", data: l.data, topics: l.topics as [Hex, ...Hex[]] }); } catch { continue; }
    const a = ev.args;
    const w = wallets.get(l.address.toLowerCase())!;
    const isUsdt0 = a.token.toLowerCase() === usdt0;
    const fuses: ExFuse[] = a.fuseIds.map((id, i) => ({ fuseId: Number(id), status: STATUS[a.status[i]] ?? "failed", input: a.inputs[i] ?? "0x", output: a.outputs[i] ?? "0x" }));
    for (const f of fuses) if (f.status !== "pass") stoppedBy.set(f.fuseId, (stoppedBy.get(f.fuseId) ?? 0) + 1);
    w.decisions++; if (!a.allowed) w.stopped++;
    if (a.allowed && isUsdt0) volume += a.amount;
    fees += a.feePaid;
    decisions.push({
      wallet: w.address, version: w.version, id: Number(a.decisionId), block: l.blockNumber, time: blockTime.get(l.blockNumber) ?? 0, tx: l.transactionHash, logIndex: l.logIndex,
      agent: a.agent, to: a.to, token: a.token, amount: formatUnits(a.amount, isUsdt0 ? 6 : 18), usdt0: isUsdt0, allowed: a.allowed, fuses, fee: formatUnits(a.feePaid, 6), memo: a.memo,
    });
  }
  decisions.sort((x, y) => y.block - x.block || y.logIndex - x.logIndex);

  const circuits: ExCircuit[] = market.fuses.map((f) => ({
    fuseId: f.fuseId, name: f.meta?.name || f.name, circuitId: f.circuitId, processor: f.processor, socket: f.socket, gates: f.gates, nState: f.nState, nIn: f.nIn,
    decisions: f.decisions, stopped: stoppedBy.get(f.fuseId) ?? 0, lifetimeEarned: f.lifetimeEarned, original: f.original, netlistHash: f.netlistHash,
  }));
  const paid = decisions.filter((d) => d.allowed).length;
  return {
    block: Number(head.number), time: Number(head.timestamp),
    wallets: [...wallets.values()].sort((x, y) => y.block - x.block),
    decisions, circuits,
    totals: {
      wallets: wallets.size, outside: [...wallets.values()].filter((w) => !w.team).length, decisions: decisions.length, paid, stopped: decisions.length - paid,
      volume: formatUnits(volume, 6), fees: formatUnits(fees, 6), designers: market.totalEarned, protocolBps: market.protocolBps,
    },
  };
}
