import "server-only";
import { BaseError, ContractFunctionRevertedError, createWalletClient, decodeEventLog, fallback, formatEther, http, parseEther, type Address, type Hash, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { xLayer } from "viem/chains";
import { client, DEPLOYMENT, RPCS } from "./chain";
import { fuseboxRelayAbi, fuseboxWalletAbi } from "./abi";
import { getJson, putJson } from "./store";

/**
 * Gasless agents. An agent signs a payment (EIP-712) instead of sending it; this server submits it to FuseboxRelay
 * and pays the gas. The relay is one of the wallet's agents, so the wallet's own fuses judge every relayed payment,
 * and the signer must be one of the wallet's agents too. Anyone else can submit the same signature: the relay is
 * permissionless. The server submits with its one hot key (the TapeSend crier key), which owns nothing.
 */
export const RELAY = DEPLOYMENT.relay?.address;
const KEY = process.env.HERALD_CRIER_KEY as Hex | undefined;
export const RELAY_READY = !!RELAY && !!KEY && /^0x[0-9a-fA-F]{64}$/.test(KEY);
export const RELAYER: Address | null = RELAY_READY ? privateKeyToAccount(KEY!).address : null;

/** What one wallet may have relayed for free in a UTC day, and the whole service. */
export const PER_WALLET_DAY = 25;
const ALL_DAY = 300;
/** Longest a signature may still be valid for: a signed payment shouldn't sit around for days. */
export const MAX_DEADLINE = 3600;
const MIN_GAS = parseEther("0.00008"); // the relayer's balance must cover a payment's gas reservation

export const DOMAIN = RELAY ? { name: "FuseboxRelay", version: "1", chainId: Number(DEPLOYMENT.chainId), verifyingContract: RELAY } as const : null;
export const TYPES = {
  Pay: [
    { name: "wallet", type: "address" }, { name: "token", type: "address" }, { name: "to", type: "address" }, { name: "amount", type: "uint256" },
    { name: "memo", type: "string" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" },
  ],
  Freeze: [{ name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }],
} as const;

export type RelayRequest =
  | { kind: "pay"; wallet: Address; token: Address; to: Address; amount: bigint; memo: string; signer: Address; deadline: bigint; signature: Hex }
  | { kind: "freeze"; wallet: Address; signer: Address; deadline: bigint; signature: Hex };

export class RelayRefused extends Error {
  constructor(message: string, public status = 400, public code = "refused") { super(message); }
}

const day = () => Math.floor(Date.now() / 86_400_000);

/** Plain words for every way a relayed call can revert. */
const WHY: Record<string, string> = {
  BadSignature: "The signature doesn't match this exact payment, or its nonce was already used. Sign again with the signer's current nonce.",
  NotAnAgent: "The signer isn't one of this wallet's agents (or the owner switched it off).",
  NotAllowedToFreeze: "Only the wallet's agents, its owner or an approver can freeze it.",
  Expired: "The signature's deadline has passed. Sign it again.",
  NotAgent: "Gasless is off for this wallet: its owner hasn't added the relay as an agent.",
  IsPaused: "The wallet is paused: no payment runs until the owner unpauses it.",
  TokenNotEnabled: "The wallet doesn't pay in that token.",
  BadPayee: "That payee address isn't allowed.",
  ZeroAmount: "The amount must be more than zero.",
  NoFuses: "The wallet has no fuses installed, so it pays nothing.",
  DecisionLimitReached: "The wallet reached its daily limit of decisions.",
  BlockedLimitReached: "The wallet reached its daily limit of stopped payments.",
  InsufficientGas: "Not enough gas reached the fuses.",
};

function why(e: unknown): RelayRefused {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) {
      const name = r.data?.errorName ?? "";
      return new RelayRefused(WHY[name] ?? `The relay refused it (${name || r.shortMessage}).`, 400, name || "reverted");
    }
    return new RelayRefused(e.shortMessage, 502, "chain");
  }
  return new RelayRefused((e as Error).message ?? "Couldn't relay it.", 502, "chain");
}

function hot() {
  return createWalletClient({
    account: privateKeyToAccount(KEY!),
    chain: { ...xLayer, rpcUrls: { default: { http: [RPCS[0]] } } },
    transport: fallback(RPCS.map((u) => http(u, { timeout: 10_000 }))),
  });
}

export async function relayInfo(signer?: Address) {
  const [nonce, gas] = await Promise.all([
    signer && RELAY ? client.readContract({ address: RELAY, abi: fuseboxRelayAbi, functionName: "nonces", args: [signer] }) : Promise.resolve(null),
    RELAYER ? client.getBalance({ address: RELAYER }) : Promise.resolve(0n),
  ]);
  return {
    ready: RELAY_READY, relay: RELAY ?? null, relayer: RELAYER, chainId: Number(DEPLOYMENT.chainId),
    domain: DOMAIN, types: TYPES, limits: { perWalletPerDay: PER_WALLET_DAY, maxDeadlineSeconds: MAX_DEADLINE },
    relayerGas: formatEther(gas), ...(nonce !== null ? { nonce: nonce.toString() } : {}),
  };
}

/** Is gasless on for this wallet (is the relay one of its agents)? */
export async function gaslessOn(wallet: Address): Promise<boolean> {
  if (!RELAY) return false;
  return client.readContract({ address: wallet, abi: fuseboxWalletAbi, functionName: "isAgent", args: [RELAY] }).catch(() => false);
}

/**
 * Checks a signed request, simulates it, sends it with the server's hot key and waits for the receipt. Refuses with
 * a plain reason (RelayRefused) before spending any gas when the call would revert.
 */
export async function relay(r: RelayRequest): Promise<{ tx: Hash; allowed?: boolean; decisionId?: number; froze?: boolean; nonce: number }> {
  if (!RELAY_READY) throw new RelayRefused("Gasless relaying isn't set up on this server.", 503, "not-ready");
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (r.deadline <= now) throw new RelayRefused(WHY.Expired, 400, "Expired");
  if (r.deadline > now + BigInt(MAX_DEADLINE)) throw new RelayRefused(`Set the deadline at most ${MAX_DEADLINE / 60} minutes ahead.`, 400, "deadline");
  if (r.kind === "pay" && r.memo.length > 280) throw new RelayRefused("Keep the memo under 280 characters.", 400, "memo");
  if (!(await gaslessOn(r.wallet))) throw new RelayRefused(WHY.NotAgent, 409, "gasless-off");

  const d = day(), wKey = `relay/day/${d}/${r.wallet.toLowerCase()}.json`, allKey = `relay/day/${d}/all.json`;
  const [mine, all] = await Promise.all([getJson<{ n: number }>(wKey), getJson<{ n: number }>(allKey)]);
  // a freeze is always relayed: the emergency brake must never be rationed
  if (r.kind === "pay" && (mine?.n ?? 0) >= PER_WALLET_DAY) throw new RelayRefused(`This wallet used today's ${PER_WALLET_DAY} free relays. Its agent can still send payments itself, with gas.`, 429, "wallet-limit");
  if (r.kind === "pay" && (all?.n ?? 0) >= ALL_DAY) throw new RelayRefused("Fusebox's free relaying is used up for today. The agent can still pay itself, with gas.", 429, "day-limit");
  if ((await client.getBalance({ address: RELAYER! })) < MIN_GAS) throw new RelayRefused("Fusebox's relayer is low on gas right now. The agent can still pay itself, with gas, or anyone can submit the same signature.", 503, "relayer-gas");

  const w = hot();
  const call = r.kind === "pay"
    ? { address: RELAY!, abi: fuseboxRelayAbi, functionName: "pay" as const, args: [r.wallet, r.token, r.to, r.amount, r.memo, r.signer, r.deadline, r.signature] as const }
    : { address: RELAY!, abi: fuseboxRelayAbi, functionName: "freeze" as const, args: [r.wallet, r.signer, r.deadline, r.signature] as const };
  let gas: bigint;
  try {
    // the same checks the chain will make: signature, signer, deadline, the wallet's own reverts
    await client.simulateContract({ ...(call as Parameters<typeof client.simulateContract>[0]), account: w.account });
    gas = await client.estimateContractGas({ ...(call as Parameters<typeof client.estimateContractGas>[0]), account: w.account });
  } catch (e) { throw why(e); }

  let tx: Hash;
  try { tx = await w.writeContract({ ...(call as Parameters<typeof w.writeContract>[0]), gas: (gas * 13n) / 10n }); }
  catch (e) { throw why(e); }
  await Promise.all([putJson(wKey, { n: (mine?.n ?? 0) + 1 }), putJson(allKey, { n: (all?.n ?? 0) + 1 })]).catch(() => {});

  const rc = await client.waitForTransactionReceipt({ hash: tx, timeout: 25_000 }).catch(() => null);
  const out: { tx: Hash; allowed?: boolean; decisionId?: number; froze?: boolean; nonce: number } = { tx, nonce: -1 };
  for (const l of rc?.logs ?? []) {
    if (l.address.toLowerCase() !== RELAY!.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: fuseboxRelayAbi, data: l.data, topics: l.topics });
      if (ev.eventName === "Relayed") { out.allowed = ev.args.allowed; out.decisionId = Number(ev.args.decisionId); out.nonce = Number(ev.args.nonce); }
      if (ev.eventName === "RelayedFreeze") { out.froze = true; out.nonce = Number(ev.args.nonce); }
    } catch { /* another event */ }
  }
  if (rc && rc.status !== "success") throw new RelayRefused("The relayed transaction reverted on X Layer.", 502, "reverted");
  return out;
}

/** The agent key behind each relayed decision in a transaction (Relayed events): decision id → signer. */
export function signersIn(logs: readonly { address: Address; data: Hex; topics: readonly Hex[] }[]): Map<string, Address> {
  const m = new Map<string, Address>();
  if (!RELAY) return m;
  for (const l of logs) {
    if (l.address.toLowerCase() !== RELAY.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: fuseboxRelayAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
      if (ev.eventName === "Relayed") m.set(`${ev.args.wallet.toLowerCase()}:${ev.args.decisionId}`, ev.args.signer);
    } catch { /* another event */ }
  }
  return m;
}
