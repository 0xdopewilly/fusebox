import "server-only";
import { controllersOf } from "./timelockRead";
import { formatUnits, parseAbi, type Address } from "viem";
import { client, DEPLOYMENT, RPCS, VERSIONS } from "./chain";
import { fuseboxWalletAbi, fuseRegistryAbi } from "./abi";
import { HERALD, tsState } from "./tapesend";
import { getAtlas } from "./atlas";
import { agentMode } from "./robAgent";
import { DEMO_APIS, gate } from "./x402";
import { PUSH_READY, subscribedApprovers } from "./push";
import { STORE_KIND } from "./store";
import { followedWallets, TG_READY, tg } from "./telegram";
import index from "./deployments/mainnet-index.json";

/**
 * The status page's checks: every moving part Fusebox depends on, each with its own timeout, run in parallel and
 * cached for 30 s so a busy page can't hammer X Layer, TapeOut, NEAR AI or the store.
 */
export type Level = "ok" | "warn" | "down";
export interface Check { key: string; group: string; name: string; level: Level; value: string; detail: string; ms?: number }
export interface Status { at: number; level: Level; checks: Check[] }

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`no answer in ${ms / 1000} s`)), ms))]);
async function timed<T>(fn: () => Promise<T>, ms = 8000): Promise<{ v?: T; e?: string; ms: number }> {
  const t = Date.now();
  try { return { v: await within(fn(), ms), ms: Date.now() - t }; } catch (e) { return { e: (e as Error).message.slice(0, 120), ms: Date.now() - t }; }
}
const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };
/** A raw viem/fetch error in a few plain words: the status page never shows a request dump. */
function plain(e?: string): string {
  if (!e) return "no answer";
  if (/no answer in|timed? ?out|took too long/i.test(e)) return "no answer in time";
  const st = e.match(/Status: (\d{3})/)?.[1];
  if (st) return `an RPC refused the request (HTTP ${st})`;
  if (/not valid JSON|DOCTYPE/i.test(e)) return "an RPC answered with a web page instead of data";
  if (/fetch failed|ECONN|ENOTFOUND|network/i.test(e)) return "couldn't reach it";
  return e.split("\n")[0].slice(0, 90);
}

async function rpcHead(url: string): Promise<number> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }), cache: "no-store" });
  const j = (await r.json()) as { result?: string };
  if (!j.result) throw new Error(`HTTP ${r.status}`);
  return parseInt(j.result, 16);
}

/** Real use on mainnet, all read from X Layer: wallets (and how many have an owner other than the Fusebox deployer),
 *  payments checked, TapeOut circuit evaluations, fees paid to designers, and stops posted over TapeSend. */
async function usage() {
  const st = await tsState.get().catch(() => null);
  const wallets = [...new Set([DEPLOYMENT.atlas, ...((index as { wallets?: string[] }).wallets ?? []), ...(st?.wallets ?? [])].map((w) => w.toLowerCase()))] as Address[];
  const [owners, counts] = await Promise.all([
    Promise.all(wallets.map((w) => client.readContract({ address: w, abi: fuseboxWalletAbi, functionName: "owner" }) as Promise<Address>)).then(controllersOf),
    Promise.all(wallets.map((w) => client.readContract({ address: w, abi: fuseboxWalletAbi, functionName: "decisionCount" }) as Promise<bigint>)),
  ]);
  let earned = 0n, evals = 0n;
  for (const v of VERSIONS) {
    const n = Number(await client.readContract({ address: v.registry, abi: fuseRegistryAbi, functionName: "fuseCount" }));
    const ids = Array.from({ length: n }, (_, i) => BigInt(i + 1));
    const [e, d] = await Promise.all([
      Promise.all(ids.map((id) => client.readContract({ address: v.registry, abi: fuseRegistryAbi, functionName: "lifetimeEarned", args: [id] }) as Promise<bigint>)),
      Promise.all(ids.map((id) => client.readContract({ address: v.registry, abi: fuseRegistryAbi, functionName: "decisions", args: [id] }) as Promise<bigint>)),
    ]);
    earned += e.reduce((a, b) => a + b, 0n); evals += d.reduce((a, b) => a + BigInt(b), 0n);
  }
  const posts = HERALD ? Number(await client.readContract({ address: HERALD.hub, abi: parseAbi(["function outboxCount(address) view returns (uint256)"]), functionName: "outboxCount", args: [HERALD.container] })) : 0;
  return {
    wallets: wallets.length, outside: owners.filter((o) => !!o && o.toLowerCase() !== DEPLOYMENT.owner.toLowerCase()).length,
    payments: counts.reduce((a, b) => a + BigInt(b), 0n), evals, earned: formatUnits(earned, 6), posts,
  };
}

let cached: Status | null = null;
export async function getStatus(origin: string): Promise<Status> {
  if (cached && Date.now() - cached.at < 30_000) return cached;
  const [rpcs, atlas, trusted, offer, subs, near, use] = await Promise.all([
    Promise.all(RPCS.map((u) => timed(() => rpcHead(u), 6000).then((r) => ({ u, ...r })))),
    // one retry: a read can land on an RPC that refuses it while the others are fine
    timed(() => getAtlas(), 20_000).then((r) => (r.v ? r : timed(() => getAtlas(), 20_000))),
    // both registries (v1 runs Atlas, v2 the new wallets) must still trust TapeOut's processor
    timed(async () => (await Promise.all(VERSIONS.map((v) => client.readContract({ address: v.registry, abi: fuseRegistryAbi, functionName: "isTrustedProcessor", args: [DEPLOYMENT.processor] })))).every(Boolean)),
    timed(async () => { const g = await gate(new Request(origin + DEMO_APIS[0].path), DEMO_APIS[0]); if (g.paid) throw new Error("unexpected"); return g.response.headers.get("PAYMENT-REQUIRED") ? g.response.status : 0; }),
    timed(() => (PUSH_READY ? subscribedApprovers().then((a) => a.length) : Promise.resolve(-1))),
    timed(async () => {
      if (!process.env.NEARAI_API_KEY) return null;
      const r = await fetch(`${process.env.NEARAI_BASE_URL || "https://cloud-api.near.ai/v1"}/models`, { headers: { authorization: `Bearer ${process.env.NEARAI_API_KEY}` }, cache: "no-store" });
      return r.status;
    }),
    timed(() => usage(), 15_000),
  ]);

  const checks: Check[] = [];
  const heads = rpcs.filter((r) => r.v).map((r) => r.v as number), best = heads.length ? Math.max(...heads) : 0;
  for (const r of rpcs) {
    const behind = r.v ? best - r.v : 0;
    checks.push({ key: `rpc-${host(r.u)}`, group: "X Layer", name: `RPC · ${host(r.u)}`, ms: r.ms,
      level: r.e ? (heads.length ? "warn" : "down") : r.ms > 3000 || behind > 20 ? "warn" : "ok",
      value: r.e ? "no answer" : `${r.ms} ms`, detail: r.e ? `${/not valid JSON|DOCTYPE/i.test(r.e) ? "it answered with a web page instead of JSON (its firewall is refusing this server)" : plain(r.e)}; reads fall back to the other RPCs` : `block ${r.v!.toLocaleString("en-US")}${behind ? `, ${behind} behind` : ""}` });
  }
  const lag = best ? best - index.scannedTo : 0;
  checks.push({ key: "index", group: "X Layer", name: "Event index", level: !best ? "warn" : lag > 50_000 ? "warn" : "ok",
    value: best ? `${lag.toLocaleString("en-US")} blocks to catch up` : "unknown",
    detail: "Blocks since the committed index was built (each deploy refreshes it); the app reads the rest live, in cached windows." });

  checks.push({ key: "processor", group: "TapeOut", name: "Processor trust", level: trusted.e ? "warn" : trusted.v ? "ok" : "down",
    value: trusted.e ? "unknown" : trusted.v ? "trusted" : "untrusted",
    detail: trusted.v ? "TapeOut's processor runs the code Fusebox pinned, so every fuse evaluates." : trusted.e ? `couldn't read it just now: ${plain(trusted.e)}` : "TapeOut's processor code changed: every fuse fails closed and charges nothing until it's re-attested." });

  if (atlas.v) {
    const a = atlas.v;
    const per = a.fuses.reduce((t, f) => t + Math.min(Number(f.fee), Number(f.maxFee)), 0);
    const covers = per > 0 ? Math.floor(Number(a.feeBalance) / per + 1e-9) : 0;
    const blown = a.fuses.filter((f) => f.latched).map((f) => f.name);
    checks.push({ key: "atlas", group: "Atlas", name: "Atlas line", level: a.paused || blown.length ? "warn" : "ok",
      value: a.paused ? "paused" : blown.length ? `${blown.join(", ")} blown` : `${a.fuses.length} fuses closed`, detail: `${a.counts.decisions} decisions on mainnet; the last ${a.decisions[0] ? new Date(a.decisions[0].time * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "none yet"}.` });
    checks.push({ key: "fees", group: "Atlas", name: "Prepaid fees", level: covers < 5 ? "warn" : "ok",
      value: `${Number(a.feeBalance).toFixed(4)} USD₮0`, detail: `Covers about ${covers} more decisions at ${per.toFixed(4)} USD₮0 each.` });
  } else checks.push({ key: "atlas", group: "Atlas", name: "Atlas line", level: "warn", value: "not read this time", detail: `Atlas's line couldn't be read just now: ${plain(atlas.e)}. Atlas itself is unaffected; this check runs again in 30 s.` });

  const am = agentMode();
  checks.push({ key: "agent", group: "Services", name: "Rob the agent", level: am.mode === "llm" ? "ok" : process.env.NEARAI_API_KEY || process.env.ANTHROPIC_API_KEY ? "warn" : "ok",
    value: am.mode === "llm" ? am.label : "scripted agent", detail: am.mode === "llm" ? "The model answers, within per-visitor and per-server caps." : "The model is off or cooling down, so the scripted agent answers." });
  if (near.v !== null && near.v !== undefined || near.e) checks.push({ key: "nearai", group: "Services", name: "NEAR AI Cloud", ms: near.ms, level: near.e ? "warn" : near.v === 200 ? "ok" : "warn",
    value: near.e ? "no answer" : near.v === 200 ? `${near.ms} ms` : `HTTP ${near.v}`, detail: near.e ? `${plain(near.e)}; Rob the agent falls back to its scripted agent` : "Hosts the model behind Rob the agent and plain-English guardrails." });
  checks.push({ key: "x402", group: "Services", name: "x402 sellers", ms: offer.ms, level: offer.v === 402 ? "ok" : "down",
    value: offer.v === 402 ? "issuing offers" : "not issuing", detail: offer.v === 402 ? "The demo price sheet answers 402 with a signed Fusebox offer." : `couldn't sign an offer: ${plain(offer.e)}` });
  checks.push({ key: "alerts", group: "Services", name: "Approver alerts", level: subs.e ? "warn" : subs.v === -1 ? "warn" : "ok",
    value: subs.e ? "store unreachable" : subs.v === -1 ? "not configured" : `${subs.v} approver${subs.v === 1 ? "" : "s"} subscribed`, detail: `Web push (VAPID) with subscriptions in ${STORE_KIND === "blob" ? "a private Vercel Blob store" : "the local file store"}; swept hourly.` });

  const bot = TG_READY ? await Promise.all([tg<{ username: string }>("getMe", {}), followedWallets().catch(() => null)]) : null;
  checks.push({ key: "telegram", group: "Services", name: "Telegram alerts", level: !bot ? "warn" : bot[0] ? "ok" : "down",
    value: !bot ? "not configured" : bot[0] ? `@${bot[0].username} · ${bot[1]?.length ?? "?"} wallet${bot[1]?.length === 1 ? "" : "s"} followed` : "bot unreachable",
    detail: "A Telegram message for every payment a followed wallet's agent tries: announced at once after app, SDK and MCP payments, swept every 10 minutes." });

  // real use: informational, so these rows never change the banner
  const u = use.v;
  const usageRows: Check[] = [
    { key: "use-wallets", group: "Usage on mainnet", name: "Fusebox wallets", level: "ok", value: u ? `${u.wallets}${u.outside ? ` · ${u.outside} outside` : ""}` : "unknown",
      detail: u ? `Every wallet the two factories made, read from X Layer; "outside" means an owner other than the Fusebox deployer.` : `couldn't read it just now: ${plain(use.e)}` },
    { key: "use-payments", group: "Usage on mainnet", name: "Payments checked", level: "ok", value: u ? `${u.payments}` : "unknown",
      detail: u ? `${u.evals} TapeOut circuit evaluations in total: every fuse on a wallet's line checks every payment, paid or stopped.` : "" },
    { key: "use-designers", group: "Usage on mainnet", name: "Paid to circuit designers", level: "ok", value: u ? `${Number(u.earned).toFixed(4)} USD₮0` : "unknown",
      detail: "Lifetime check fees the registries owe or paid to fuse designers (90% of every fee), across all fuses." },
    { key: "use-tapesend", group: "Usage on mainnet", name: "On-chain alerts", level: "ok", value: u ? `${u.posts} posted` : "unknown",
      detail: "Stopped payments posted to wallets' TapeSend inboxes by circuit #15's container (FuseboxHerald)." },
  ];
  // the RPCs back each other up: one refusing us is shown on its row, but while two others answer it isn't an outage
  const rpcOk = checks.filter((c) => c.key.startsWith("rpc-") && c.level === "ok").length;
  const counts = (c: Check) => !(c.key.startsWith("rpc-") && c.level === "warn" && rpcOk >= 2);
  const level: Level = checks.some((c) => c.level === "down") ? "down" : checks.filter(counts).some((c) => c.level === "warn") ? "warn" : "ok";
  cached = { at: Date.now(), level, checks: [...checks, ...usageRows] };
  return cached;
}
