import "server-only";
import { concatHex, createWalletClient, fallback, http, keccak256, parseAbi, parseAbiItem, stringToHex, hexToString, type Address, type Hash, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { xLayer } from "viem/chains";
import { client, DEPLOYMENT, RPCS } from "./chain";
import { getJson, putJson, putOnce, remove } from "./store";
import { APP, APPROVAL_FUSES, plainAsk, plainStop, type Decision } from "./telegram";
import { describeOp, type OpFuse } from "./timelock";

/**
 * On-chain fuse alerts over TapeSend (TapeOut's DeWEB messaging layer). Every payment a Fusebox wallet's fuses stop is
 * posted, once, to that wallet's TapeSend inbox on X Layer: endpoint uint32(0) ‖ uint64(196) ‖ wallet, on the DeWEB
 * hub. The sender is the container of Fusebox's circuit #15, which FuseboxHerald holds; this server only has the
 * herald's crier key, which can post and do nothing else. Anyone can read the inbox straight from the hub.
 */
const H = DEPLOYMENT.herald;
const KEY = process.env.HERALD_CRIER_KEY as Hex | undefined;
export const TS_READY = !!H && !!KEY && /^0x[0-9a-fA-F]{64}$/.test(KEY);
export const HERALD = H;
const PER_HOUR = 6; // alerts per wallet per hour; beyond that the wallet page and Telegram still show every stop

const heraldAbi = parseAbi([
  "function post(bytes32 to, bytes32 ref, bytes payload) returns (uint256)",
  "function postMany(bytes32[] to, bytes[] payloads)",
]);
const hubAbi = parseAbi([
  "function inboxCount(bytes32 to) view returns (uint256)",
  "function inboxPage(bytes32 to, uint256 start, uint256 n) view returns ((address from, uint56 blockNumber, uint40 timestamp, bytes32 digest)[])",
]);
const SENT = parseAbiItem("event Sent(bytes32 indexed to, address indexed from, bytes32 indexed ref, uint256 inboxIndex, uint256 outboxIndex, bytes payload)");

/** TapeSend endpoint of an address on X Layer. */
export const endpointOf = (a: Address): Hex => `0x${((BigInt(DEPLOYMENT.chainId) << 160n) | BigInt(a)).toString(16).padStart(64, "0")}`;

/** A public TapeSend message: magic "TS", format 2, kind 0 (public), then the TAP-10 content JSON. */
export function encodeMessage(m: { subject: string; body: string; ts?: number }): Hex {
  const json = JSON.stringify({ v: 1, kind: "message", subject: m.subject, body: m.body, ...(m.ts !== undefined ? { ts: m.ts } : {}) });
  return concatHex(["0x54530200", stringToHex(json)]);
}
export function decodeMessage(payload: Hex): { subject: string; body: string; ts: number | null } | null {
  if (!payload.toLowerCase().startsWith("0x54530200")) return null;
  try {
    const v = JSON.parse(hexToString(`0x${payload.slice(10)}`)) as { v?: number; kind?: string; subject?: unknown; body?: unknown; ts?: unknown };
    if (v.v !== 1 || v.kind !== "message" || typeof v.body !== "string") return null;
    return { subject: typeof v.subject === "string" ? v.subject.slice(0, 200) : "", body: v.body.slice(0, 4000), ts: Number.isSafeInteger(v.ts) ? (v.ts as number) : null };
  } catch { return null; }
}

function crier() {
  return createWalletClient({
    account: privateKeyToAccount(KEY!),
    chain: { ...xLayer, rpcUrls: { default: { http: [RPCS[0]] } } },
    transport: fallback(RPCS.map((u) => http(u, { timeout: 10_000 }))),
  });
}

const ZERO = "0x0000000000000000000000000000000000000000";
const OKLINK = "https://www.oklink.com/xlayer";
const sh = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const approversAbi = parseAbi(["function approvers() view returns (address[3])", "function owner() view returns (address)"]);

/** Claims the right to post one alert: once per `once` key, and at most PER_HOUR per `rateKey` per hour. */
async function claim(rateKey: string, once: string, value: unknown): Promise<boolean> {
  const hour = Math.floor(Date.now() / 3_600_000);
  const rate = (await getJson<{ hour: number; n: number }>(`ts/rate/${rateKey}.json`)) ?? { hour, n: 0 };
  const n = rate.hour === hour ? rate.n : 0;
  if (n >= PER_HOUR) return false;
  if (!(await putOnce(once, value))) return false;
  await putJson(`ts/rate/${rateKey}.json`, { hour, n: n + 1 });
  return true;
}

/** A change an owner queued on a Fusebox owner timelock (its Queued event), and who should hear about it. */
export interface QueuedChange {
  timelock: Address; id: number; target: Address; value: bigint; data: Hex; eta: number; tx: Hash;
  guardian: Address;
  /** the Fusebox wallet the change is for, when the target is one this timelock owns */
  wallet: Address | null;
  fuses?: OpFuse[];
}

/** What the wallet's inbox and the guardian's inbox read when a change is queued. */
export function plainQueued(q: QueuedChange): { subject: string; body: string } {
  const d = describeOp({ target: q.target, data: q.data, value: q.value.toString() }, q.wallet, q.timelock, DEPLOYMENT.usdt0, q.fuses ?? []);
  const when = new Date(q.eta * 1000).toISOString().slice(0, 16).replace("T", " ");
  const what = q.wallet ? `wallet ${sh(q.wallet)}` : `timelock ${sh(q.timelock)}`;
  const lines = [
    `The owner queued a change on ${what}, through its owner timelock:`,
    ``,
    d.en,
    ``,
    d.loosens
      ? `It can run from ${when} UTC. Until then it waits in public, and the owner${q.guardian !== ZERO ? " or the guardian" : ""} can cancel it. If nobody you trust asked for this, freeze the wallet and cancel it.`
      : `It only makes the wallet stricter. It can run from ${when} UTC.`,
    ``,
    q.wallet ? `Wallet (freeze and cancel here): ${APP}/app/w/${q.wallet}` : `Timelock: ${OKLINK}/address/${q.timelock}`,
    `Queued in: ${OKLINK}/tx/${q.tx}`,
  ];
  return { subject: `Change queued on ${what}: ${d.en}`.slice(0, 200), body: lines.join("\n") };
}

/** The approvers of a wallet whose Two of Three or Lead Approver stopped `d`, each with their seat. */
async function askees(d: Decision): Promise<{ seat: number; who: Address }[]> {
  if (!d.fuseIds.some((id, i) => APPROVAL_FUSES.includes(id) && d.status[i] === 1)) return [];
  const seats = await client.readContract({ address: d.wallet, abi: approversAbi, functionName: "approvers" }).catch(() => null);
  return (seats ?? []).map((who, seat) => ({ seat, who })).filter((x) => x.who !== ZERO);
}

/**
 * Posts every alert among `ds` and `queued` that hasn't been posted, in one transaction, and returns it:
 *  - each stopped payment, to the wallet's inbox;
 *  - when Two of Three or Lead Approver stopped it, a request to each approver's own inbox, with the approve link;
 *  - each change queued on an owner timelock, to the wallet's inbox and the guardian's.
 */
export async function postStops(ds: Decision[], queued: QueuedChange[] = []): Promise<{ posted: number; asks?: number; notices?: number; tx?: Hash }> {
  if (!TS_READY) return { posted: 0 };
  const ts = Math.floor(Date.now() / 1000);
  const to: Hex[] = [], payloads: Hex[] = [], undo: string[] = [];
  let posted = 0, asks = 0, notices = 0;
  for (const d of ds) {
    if (d.allowed) continue;
    const once = `ts/sent/${d.wallet.toLowerCase()}/${d.id}.json`;
    if (!(await claim(d.wallet.toLowerCase(), once, { tx: d.tx, at: Date.now() }))) continue;
    undo.push(once);
    to.push(endpointOf(d.wallet)); payloads.push(encodeMessage({ ...plainStop(d), ts })); posted++;
    for (const a of await askees(d)) { to.push(endpointOf(a.who)); payloads.push(encodeMessage({ ...plainAsk(d, a.seat), ts })); asks++; }
  }
  for (const q of queued) {
    const once = `ts/tl/${q.timelock.toLowerCase()}/${q.id}.json`;
    if (!(await claim(q.timelock.toLowerCase(), once, { tx: q.tx, at: Date.now() }))) continue;
    undo.push(once);
    const m = encodeMessage({ ...plainQueued(q), ts });
    for (const who of new Set([q.wallet ?? q.timelock, ...(q.guardian !== ZERO ? [q.guardian] : [])].map((a) => a.toLowerCase()))) {
      to.push(endpointOf(who as Address)); payloads.push(m); notices++;
    }
  }
  if (!to.length) return { posted: 0 };
  const w = crier();
  try {
    const tx = to.length === 1
      ? await w.writeContract({ address: H!.address, abi: heraldAbi, functionName: "post", args: [to[0], `0x${"0".repeat(64)}`, payloads[0]] })
      : await w.writeContract({ address: H!.address, abi: heraldAbi, functionName: "postMany", args: [to, payloads] });
    return { posted, asks, notices, tx };
  } catch (e) {
    // nothing went out: let the next notify or sweep try these again
    await Promise.all(undo.map((k) => remove(k).catch(() => {})));
    throw e;
  }
}

/** Whether `wallet` is owned by `timelock` right now (a queued call to any other address is announced to the guardian only). */
export async function ownedBy(wallet: Address, timelock: Address): Promise<boolean> {
  const o = await client.readContract({ address: wallet, abi: approversAbi, functionName: "owner" }).catch(() => null);
  return !!o && o.toLowerCase() === timelock.toLowerCase();
}

// ---- reading an inbox back -----------------------------------------------------------------------------------

export interface ChainAlert { index: number; fromFusebox: boolean; from: Address; time: number; subject: string; body: string; tx: Hash; verified: boolean }

/**
 * The latest messages in a wallet's TapeSend inbox, read from the hub: the inbox entry (sender, block, digest) from
 * storage, the payload from that block's Sent event, checked against the digest. Messages from anyone but Fusebox's
 * container are reported as such and never shown as Fusebox's.
 */
export async function inboxOf(wallet: Address, n = 10): Promise<{ count: number; alerts: ChainAlert[] }> {
  if (!H) return { count: 0, alerts: [] };
  const to = endpointOf(wallet);
  const count = Number(await client.readContract({ address: H.hub, abi: hubAbi, functionName: "inboxCount", args: [to] }));
  if (!count) return { count, alerts: [] };
  const start = Math.max(0, count - n);
  const page = await client.readContract({ address: H.hub, abi: hubAbi, functionName: "inboxPage", args: [to, BigInt(start), BigInt(count - start)] });
  const blocks = [...new Set(page.map((e) => Number(e.blockNumber)))];
  const logs = (await Promise.all(blocks.map((b) => client.getLogs({ address: H.hub, event: SENT, args: { to }, fromBlock: BigInt(b), toBlock: BigInt(b) })))).flat();
  const alerts: ChainAlert[] = [];
  page.forEach((e, k) => {
    const index = start + k;
    const l = logs.find((x) => Number(x.args.inboxIndex) === index);
    const payload = (l?.args.payload ?? "0x") as Hex;
    const ref = (l?.args.ref ?? `0x${"0".repeat(64)}`) as Hex;
    const verified = !!l && keccak256(concatHex([ref, keccak256(payload)])) === e.digest;
    const m = verified ? decodeMessage(payload) : null;
    alerts.push({
      index, from: e.from, fromFusebox: e.from.toLowerCase() === H.container.toLowerCase(), time: Number(e.timestamp),
      subject: m?.subject ?? "", body: m?.body ?? "", tx: (l?.transactionHash ?? "0x") as Hash, verified: verified && !!m,
    });
  });
  return { count, alerts: alerts.reverse() };
}

// ---- the sweep's own cursor and wallet list ------------------------------------------------------------------

export const tsState = {
  get: () => getJson<{ block: number; wallets: string[] }>("ts/sweep.json"),
  set: (block: number, wallets: string[]) => putJson("ts/sweep.json", { block, wallets, at: Date.now() }),
};
