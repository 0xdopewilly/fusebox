import "server-only";
import { parseAbi, type Address } from "viem";
import { client, DEPLOYMENT, VERSIONS } from "./chain";
import { fuseboxWalletAbi } from "./abi";
import { tsState } from "./tapesend";
import { controllersOf } from "./timelockRead";
import index from "./deployments/mainnet-index.json";
import handles from "./founders.json";

/**
 * Founding wallets: the first ten Fusebox wallets owned by someone outside the team, read from X Layer (owner and
 * payment count), in the order Fusebox learned them. A tester who opts in gets their X handle beside their wallet
 * (lib/founders.json, keyed by wallet, lowercase).
 */
export const SLOTS = 10;
export interface Founder { n: number; wallet: Address; owner: Address; payments: number; handle: string | null }

const factoryAbi = parseAbi(["function isWallet(address) view returns (bool)"]);
const H = handles as Record<string, { x?: string }>;

/** Every known Fusebox wallet: the deploy-time index, Atlas, and what the sweep or the wizard has registered since. */
export async function knownWallets(): Promise<string[]> {
  const st = await tsState.get().catch(() => null);
  return [...new Set([DEPLOYMENT.atlas, ...((index as { wallets?: string[] }).wallets ?? []), ...(st?.wallets ?? [])].map((w) => w.toLowerCase()))];
}

/** Which factory made `wallet`, if any: the check before Fusebox trusts a wallet someone reports. */
export async function versionOf(wallet: Address) {
  for (const v of VERSIONS) if (await client.readContract({ address: v.factory, abi: factoryAbi, functionName: "isWallet", args: [wallet] })) return v;
  return null;
}

let cache: { at: number; v: Founder[] } | null = null;
export async function founders(): Promise<Founder[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.v;
  const wallets = (await knownWallets()) as Address[];
  const [owners, counts] = await Promise.all([
    Promise.all(wallets.map((w) => client.readContract({ address: w, abi: fuseboxWalletAbi, functionName: "owner" }) as Promise<Address>)).then(controllersOf),
    Promise.all(wallets.map((w) => client.readContract({ address: w, abi: fuseboxWalletAbi, functionName: "decisionCount" }) as Promise<bigint>)),
  ]);
  const team = DEPLOYMENT.owner.toLowerCase();
  const v = wallets
    .map((w, i) => ({ wallet: w, owner: owners[i] as Address, payments: Number(counts[i]) }))
    .filter((x) => x.owner.toLowerCase() !== team)
    .slice(0, SLOTS)
    .map((x, i) => ({ n: i + 1, ...x, handle: H[x.wallet.toLowerCase()]?.x?.replace(/^@/, "") || null }));
  cache = { at: Date.now(), v };
  return v;
}
