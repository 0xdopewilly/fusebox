import "server-only";
import { createPublicClient, fallback, http, type Address } from "viem";
import { xLayer } from "viem/chains";
import fork from "./deployments/fork.json";
import mainnet from "./deployments/mainnet.json";
import { versionsOf } from "./versions";

export interface Deployment {
  chainId: number; tag: string; fromBlock: number; block: number;
  registry: Address; factory: Address; processor: Address; circuitIds: number[]; fuseIds: number[];
  atlas: Address; owner: Address; agent: Address; supplier: Address; approvers: Address[]; usdt0: Address;
  v2: { registry: Address; factory: Address; fromBlock: number; block: number; circuitIds: number[]; fuseIds: number[]; demo?: Address };
  /** FuseboxHerald: holds circuit #15 and posts fuse alerts over TapeSend (mainnet only) */
  herald?: { address: Address; hub: Address; circuitId: number; container: Address; crier: Address; block: number };
  /** FuseboxTimelockFactory: owner timelocks (mainnet only) */
  timelock?: { factory: Address; block: number; tx: string };
  /** FuseboxRelay: gasless agents (an agent signs, anyone submits; the server submits with its crier key) */
  relay?: { address: Address; block: number; tx: string; relayer: Address };
}

/** Which Fusebox deployment the app reads: X Layer mainnet, or the local fork rehearsal with FUSEBOX_DEPLOYMENT=fork. */
export const DEPLOYMENT: Deployment = (process.env.FUSEBOX_DEPLOYMENT === "fork" ? fork : mainnet) as Deployment;
export const IS_FORK = DEPLOYMENT.tag === "fork";
/** The wallet the scam demos check against: Atlas's v2 twin (same limits, plus the Repeat Guard), else Atlas. */
export const DEMO_WALLET: Address = DEPLOYMENT.v2.demo ?? DEPLOYMENT.atlas;
export const { V1, V2, VERSIONS, CURRENT, versionOf, isBuiltIn } = versionsOf(DEPLOYMENT);
export const RPC = process.env.FUSEBOX_RPC || (IS_FORK ? "http://127.0.0.1:8547" : "https://rpc.xlayer.tech");

/** X Layer's public RPCs intermittently answer with a CDN error page, so reads fall back across three of them. */
export const RPCS = IS_FORK || process.env.FUSEBOX_RPC ? [RPC] : ["https://rpc.xlayer.tech", "https://tapeout.net/rpc-xlayer", "https://xlayer.drpc.org"];
export const client = createPublicClient({
  chain: { ...xLayer, rpcUrls: { default: { http: [RPC] } } },
  // with fallbacks, a hung RPC gives up after 6 s and the next one answers; a single RPC (a fork) gets more patience.
  // Parallel reads share one JSON-RPC batch per RPC; drpc's public endpoint answers HTTP 400 to a batch of more than 3,
  // so the fallback that should catch a slow rpc.xlayer.tech would fail every batched read without the smaller size.
  transport: fallback(RPCS.map((u) => http(u, { timeout: RPCS.length > 1 ? 6_000 : 15_000, retryCount: RPCS.length > 1 ? 0 : 1, batch: { batchSize: /drpc\.org/.test(u) ? 3 : 40, wait: 4 } })), { retryCount: 1 }),
  batch: { multicall: true },
});
