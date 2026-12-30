/**
 * fusebox-sdk: pay from an AI agent's Fusebox wallet on X Layer, where every payment has to pass logic-circuit
 * "fuses" taped out on TapeOut. Check a payment for free, pay with the agent's key (checked first, so a refusal
 * costs nothing), read the wallet, follow its decisions live, approve or freeze.
 */
import {
  createPublicClient, createWalletClient, decodeEventLog, defineChain, formatUnits, getAddress, http, isAddress, parseUnits,
  type Account, type Address, type Chain, type Hash, type Hex, type PublicClient, type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { fuseboxWalletAbi, fuseRegistryAbi, tapeoutProcessorAbi } from "./abi.js";
import { encodeHeader, decodeHeader, readPaymentRequired, pickFusebox, memoFor, proofMessage, HEADER, X402_VERSION, type PaymentRequirements, type PaymentRequired, type PaymentPayload, type SettleResponse } from "./x402.js";

export { fuseboxWalletAbi, fuseRegistryAbi, fuseboxFactoryAbi, tapeoutProcessorAbi } from "./abi.js";
export * as x402 from "./x402.js";
export { RULES, type RuleTemplate } from "./rules.js";
import { RULES, type RuleTemplate } from "./rules.js";

/** X Layer mainnet (chain 196). */
export const xLayer: Chain = defineChain({
  id: 196, name: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/xlayer" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

/**
 * Fusebox on X Layer mainnet. `registry` and `factory` are v2 (Nov 20): new wallets and the fuse market, with the
 * Repeat Guard. v1 (Nov 15) holds Atlas, the public demo wallet, and the first wallets, which keep working. A wallet
 * always reads its own registry, so the client below works with either.
 */
export const ADDRESSES = {
  registry: "0x2583928546a614A2fD993B5C106ED9aD0E781AB6",
  factory: "0xdFc9b1d715efB2bCDAd8f848A5E3b4e2c243EE9B",
  registryV1: "0x852a278322667BB86A2665a38CbC5Bfd551B20d7",
  factoryV1: "0x192C099a18ed42612b6e74f243f8dF1EE0E3E7a5",
  atlas: "0x0Db0457715a6445D8a65F820d717a6B39Be66800",
  usdt0: "0x779Ded0c9e1022225f8E0630b35a9b54bE713736",
  /** FuseboxRelay: gasless agents (an agent signs a payment, anyone submits it) */
  relay: "0x30c5267870bA23e6C748a7F6a4Dd353982B66D9d",
} as const satisfies Record<string, Address>;

const relayAbi = [
  { type: "function", name: "nonces", stateMutability: "view", inputs: [{ name: "signer", type: "address" }], outputs: [{ type: "uint256" }] },
] as const;
/** The EIP-712 types an agent signs for a gasless payment (domain: FuseboxRelay, version 1, X Layer, the relay). */
export const RELAY_TYPES = {
  Pay: [
    { name: "wallet", type: "address" }, { name: "token", type: "address" }, { name: "to", type: "address" }, { name: "amount", type: "uint256" },
    { name: "memo", type: "string" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" },
  ],
} as const;

/** A payment an agent signed for FuseboxRelay: anyone can submit it (POST it to /api/relay, or call the relay). */
export interface SignedPayment {
  kind: "pay"; wallet: Address; token: Address; to: Address; amount: string; memo: string; signer: Address; deadline: string; nonce: string; signature: Hex;
}

const EXPLORER = "https://www.oklink.com/xlayer";
const SHIPPED = new Set([1, 2, 3, 4, 5]); // the fuses Fusebox ships (5, the Repeat Guard, is v2); other designs describe themselves in metadata
const SOCKET_NAME: Record<number, string> = { 1: "Daily Cap", 2: "Payee Guard", 3: "Breaker", 4: "Two of Three", 5: "Repeat Guard" };
const STATUS: Verdict[] = ["pass", "blew", "failed", "untrusted"];
const erc20 = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }] as const;
const usd = (v: bigint) => formatUnits(v, 6);

export type Verdict = "pass" | "blew" | "failed" | "untrusted";

export interface FuseState {
  slot: number; fuseId: number; name: string; socket: number; circuitId: number; processor: Address;
  /** the designer's current fee and the most this wallet accepts, in USDT0 per check */
  fee: string; maxFee: string;
  /** the owner's two settings, in the socket's units (USDT0 or hours) */
  settings: { a: number; b: number };
  /** a sequential fuse that would refuse a clean payment right now (for example a tripped Breaker) */
  blown: boolean;
  spentToday: string;
}

export interface WalletStatus {
  wallet: Address; owner: Address; paused: boolean; balance: string; feeBalance: string;
  decisions: number; paid: number; stopped: number;
  limits: { decisionsPerDay: number; blockedPerDay: number };
  fuses: FuseState[];
}

export interface CheckResult {
  allowed: boolean; to: Address; amount: string; block: number;
  /** set when an approval fuse is what said no: where the wallet's approvers sign this exact payment */
  approvalUrl?: string;
  fuses: { name: string; verdict: Verdict; why: string }[];
  /** one sentence for a person (or an agent) to read */
  summary: string;
}

export interface PayResult {
  /** the payment went through */
  paid: boolean;
  /** a transaction was sent (false when the free check already said no) */
  sent: boolean;
  decisionId?: number; tx?: Hash; txUrl?: string; feePaid?: string;
  fuses: { name: string; verdict: Verdict }[];
  summary: string;
  check?: CheckResult;
  /** the payment needs approvers' signatures before a retry can pass; `notified` = devices alerted (null if that failed) */
  needsApproval?: { url: string; notified?: number | null };
}

/** A payment waiting on an approver (from pending()). */
export interface PendingApproval {
  wallet: Address; to: Address; amount: string; memo: string; attempts: number; last: number;
  seats: Address[]; mySeat: number; signed: number; threshold: number | null; url: string;
}

export interface Decision {
  id: number; time: number; to: Address; amount: string; paid: boolean; fee: string; tx?: Hash;
  fuses: { name: string; verdict: Verdict }[];
}

/** What fetch() did with a URL that may cost money (x402). */
export interface FetchResult {
  /** the final response: the resource when it was paid for (or free), the seller's 402 when it wasn't */
  response: Response;
  /** set when the URL asked for payment */
  payment?: {
    /** the price went through the fuses and the seller accepted it */
    paid: boolean;
    price: string; payTo: Address; resource: string;
    /** one sentence for a person (or an agent) to read */
    summary: string;
    fuses?: { name: string; verdict: Verdict }[];
    tx?: Hash; txUrl?: string; decisionId?: number;
    /** the seller's settlement (PAYMENT-RESPONSE) */
    settlement?: SettleResponse;
    /** the payment needs approvers' signatures before a retry can pass */
    needsApproval?: { url: string };
    /** dryRun: what the fuses would say, nothing paid */
    check?: CheckResult;
  };
}

/** Pre-flight: a payment run through a line of TapeOut circuits for any agent wallet (see preflight()). */
export interface PreflightRequest {
  /**
   * The line: live fuses by registry id or by ready-made rule name, with their settings,
   * e.g. [{ rule: "daily-budget", a: 50 }, { fuseId: 3 }]. See RULES.
   */
  line: ({ fuseId: number; a?: number; b?: number } | { rule: string; a?: number; b?: number })[];
  payment: { amount: string | number; to?: string };
  context?: {
    /** USD₮0 already paid today through this line */
    spentToday?: string | number;
    payee?: { saved: boolean; hoursSinceSaved?: number };
    /** which of three approvers signed this exact payment, or how many */
    approvals?: [boolean, boolean, boolean] | number;
    /** latch state from the previous result's `state` */
    state?: Record<string, Hex>;
    /** Repeat Guard: hours since this exact payment (payee and amount) last went out; leave it out if never */
    samePaymentHoursAgo?: number;
    /** Repeat Guard: the owner cleared one repeat of this payment */
    repeatCleared?: boolean;
  };
}
export interface PreflightResult {
  allowed: boolean; block: number; summary: string;
  fuses: { fuseId: number; name: string; socket: number; circuitId: number; processor: Address; settings: { a: number; b: number }; verdict: "pass" | "blew" | "error"; why: string; blownAfter?: boolean }[];
  /** send this back as context.state next time, so latches (the Breaker) remember */
  state: Record<string, Hex>;
}

/**
 * Check a payment against a line of TapeOut circuits before an agent signs it from any wallet: no Fusebox wallet
 * needed. Every verdict is TapeOut's own eval/step on X Layer, read-only and free; you supply the context a Fusebox
 * wallet would keep on-chain (today's spend, the payee, approvals, latch state).
 */
export async function preflight(req: PreflightRequest, opts: { api?: string } = {}): Promise<PreflightResult> {
  const api = (opts.api ?? "https://usefusebox.com").replace(/\/$/, "");
  const line = req.line.map((f) => ("rule" in f ? { fuseId: liveFuse(f.rule), a: f.a, b: f.b } : f));
  const body = { ...req, line, payment: { ...req.payment, amount: String(req.payment.amount) }, context: req.context ? { ...req.context, spentToday: req.context.spentToday === undefined ? undefined : String(req.context.spentToday) } : undefined };
  const r = await fetch(`${api}/api/preflight`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const j = (await r.json().catch(() => ({}))) as PreflightResult & { error?: string };
  if (!r.ok) throw new FuseboxError(j.error ?? `Pre-flight unavailable (${r.status}).`);
  return j;
}

/** What the open web says about a payee: see checkPayee. */
export type PayeeWebStatus = "flagged" | "caution" | "named" | "seen" | "unknown" | "unavailable";
export interface PayeeWebCheck {
  address: Address;
  /** flagged: an explorer or intel label with scam words, an explorer phishing warning, or a sanctions list.
   *  caution: pages name it next to scam words. named: an explorer gives it a clean name. seen: pages mention it,
   *  none report it. unknown: no page mentions it. unavailable: the check couldn't run (nothing changes). */
  status: PayeeWebStatus;
  available: boolean;
  headline: string;
  label?: { name: string; source: string; bad: boolean };
  /** pages that contain the address, and how many of them report it */
  pages?: number;
  reports?: number;
  /** sources only (no page titles or text), so nothing from a web page reaches an agent as instructions */
  findings?: { source: string; kind: "explorer" | "intel" | "sanctions" | "community" | "research" | "page"; url: string; strong: boolean; report: boolean; words: string[]; label?: string }[];
  checkedAt: number;
  by: "Exa";
}

/**
 * Ask what the open web says about a payee before paying it: Fusebox searches the address with Exa and reads the
 * results with plain string matching. Only the address is sent. Advisory: it never approves a payment and no fuse
 * reads it. Treat "flagged" as a stop and "unknown" or "seen" as no news, never as safe.
 */
export async function checkPayee(address: Address | string, opts: { api?: string } = {}): Promise<PayeeWebCheck> {
  if (!isAddress(String(address), { strict: false })) throw new FuseboxError("checkPayee needs an EVM address (0x…).");
  const api = (opts.api ?? "https://usefusebox.com").replace(/\/$/, "");
  const r = await fetch(`${api}/api/payee-check?address=${getAddress(String(address).toLowerCase())}&brief=1`, { signal: AbortSignal.timeout(20_000) });
  const j = (await r.json().catch(() => ({}))) as PayeeWebCheck & { error?: string };
  if (!r.ok) throw new FuseboxError(j.error ?? `Payee check unavailable (${r.status}).`);
  return j;
}

/** What a call, a signature or an address would hand over, and what the web says about whoever gets it: see checkSpender. */
export type SpenderRole = "spender" | "operator" | "contract";
export type SpenderRisk = "unlimited" | "wallet-spender" | "unknown-contract" | "operator-all" | "not-deployed";
export interface SpenderWebCheck {
  address: Address;
  role: SpenderRole | "recipient";
  /** flagged / caution / named / seen / unknown, as for a payee; unavailable: the web check couldn't run */
  status: PayeeWebStatus;
  /** what the chain and the call add: an unlimited allowance, a plain wallet as spender, a contract nobody writes about… */
  risks: SpenderRisk[];
  /** code at the address on X Layer; null when the chain couldn't be read */
  contract: boolean | null;
  headline: string;
  lead: string;
  reason?: string;
  token?: Address;
  amount?: string;
  unlimited?: boolean;
  /** the payee web check's reading of the same address (sources only, no page text) */
  web: PayeeWebCheck;
  by: "Exa";
}
export interface CallWebCheck {
  /** the decoded call: kind (allowance, operator, permit, transfer, call, none), function, target, and who gets what */
  call: { kind: "allowance" | "operator" | "permit" | "transfer" | "call" | "none"; fn?: string; target?: Address; en: string; via?: "execute" | "queue"; subjects: { role: SpenderRole | "recipient"; address: Address; token?: Address; amount?: string; unlimited?: boolean; revoke?: boolean }[] };
  checks: SpenderWebCheck[];
  /** the worst of the checks, or "nothing-to-check" (a revoke, a plain transfer) */
  status: PayeeWebStatus | "nothing-to-check";
  headline: string;
}

const API = (opts: { api?: string }) => (opts.api ?? "https://usefusebox.com").replace(/\/$/, "");
async function getJson<T>(url: string, init: RequestInit | undefined, what: string): Promise<T> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(25_000) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new FuseboxError(j.error ?? `${what} unavailable (${r.status}).`);
  return j;
}

/**
 * Before an agent (or anyone) grants an allowance, an approval for all or a contract call, ask what the open web says
 * about the address that would get the power (Exa, through Fusebox) and whether it's a contract on X Layer. Only the
 * address is sent to Exa. Advisory: it never approves anything and no fuse reads it. Treat "flagged" as a stop.
 */
export async function checkSpender(address: Address | string, opts: { api?: string; role?: SpenderRole } = {}): Promise<SpenderWebCheck> {
  if (!isAddress(String(address), { strict: false })) throw new FuseboxError("checkSpender needs an EVM address (0x…).");
  return getJson(`${API(opts)}/api/spender-check?address=${getAddress(String(address).toLowerCase())}&role=${opts.role ?? "spender"}&brief=1`, undefined, "Spender check");
}

/**
 * Decode a call (target + calldata) or an EIP-712 signature request (Permit, PermitSingle, PermitBatch…) and check
 * every address it would hand power to. Unwraps a Fusebox wallet's execute and a timelock's queue.
 */
export async function checkCall(input: { target: Address | string; data?: Hex | string } | { typedData: unknown }, opts: { api?: string } = {}): Promise<CallWebCheck> {
  if (!("typedData" in input) && !isAddress(String(input.target), { strict: false })) throw new FuseboxError("checkCall needs the target contract's address (0x…).");
  return getJson(`${API(opts)}/api/spender-check?brief=1`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }, "Spender check");
}

/** Does an invoice's payment address appear on the vendor's own website? See checkInvoice. */
export type InvoiceStatus = "on-site" | "forum-only" | "warned" | "elsewhere" | "absent" | "not-on-site" | "flagged" | "unavailable";
export interface InvoiceWebCheck {
  address: Address;
  /** the vendor's domain, read from the website, email or domain you passed */
  domain: string;
  /** on-site: on a page of the vendor's domain (a match, not proof). forum-only: only in forum or mailing-list posts
   *  there. warned: there, but next to scam words. elsewhere: not there, other pages mention it. absent: nowhere the
   *  search can find. not-on-site: not there (the wider web check couldn't run). flagged: the payee web check flags
   *  it. unavailable: the site search couldn't run. */
  status: InvoiceStatus;
  /** anyone can publish on the domain (github.com, medium.com…), so a match there says little */
  shared: boolean;
  /** the vendor's pages that show the address: URL, host, forum or not, scam words next to it (no page text) */
  pages: { url: string; host: string; forum: boolean; words: string[]; date?: string }[];
  /** pages off the vendor's domain that mention it */
  elsewhere: { url: string; domain: string; source: string; kind: string; report: boolean; words: string[] }[];
  web: PayeeWebStatus;
  headline: string;
  payee: PayeeWebCheck;
  checkedAt: number;
  by: "Exa";
}

/**
 * Before paying an invoice, check that its payment address appears on the vendor's own website: Fusebox searches
 * that domain only, with Exa. `vendor` is the vendor's website, email address or domain. Only the address and the
 * domain are sent. Found on the site is a match, never proof (sites get hacked); not found isn't proof of a scam
 * (many vendors never publish one). Advisory: it never approves a payment and no fuse reads it.
 */
export async function checkInvoice(address: Address | string, vendor: string, opts: { api?: string } = {}): Promise<InvoiceWebCheck> {
  if (!isAddress(String(address), { strict: false })) throw new FuseboxError("checkInvoice needs the invoice's payment address (0x…).");
  if (!String(vendor ?? "").trim()) throw new FuseboxError("checkInvoice needs the vendor's website, email or domain.");
  return getJson(`${API(opts)}/api/invoice-check?address=${getAddress(String(address).toLowerCase())}&vendor=${encodeURIComponent(String(vendor).trim())}&brief=1`, undefined, "Invoice check");
}

export interface FuseboxOptions {
  /** the Fusebox wallet (default: Atlas, the public demo wallet) */
  wallet?: Address;
  /** X Layer RPC (default https://rpc.xlayer.tech) */
  rpc?: string;
  /** the agent's (or an approver's) key or viem account; without it the client is read-only */
  account?: Account | Hex;
  /** where history() reads the indexed log (default the hosted Fusebox app) */
  api?: string;
  publicClient?: PublicClient;
  walletClient?: WalletClient;
}

function decodeMeta(uri: string): { name?: string; summary?: string; rule?: string } | null {
  const m = /^data:application\/json(;charset=utf-8)?(;base64)?,(.*)$/is.exec(uri.trim());
  if (!m) return null;
  try {
    const raw = m[2] ? (typeof atob === "function" ? new TextDecoder().decode(Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0))) : Buffer.from(m[3], "base64").toString("utf8")) : decodeURIComponent(m[3]);
    const j = JSON.parse(raw) as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : undefined);
    return { name: s(j.name), summary: s(j.summary), rule: s(j.rule) };
  } catch { return null; }
}

export class FuseboxError extends Error {}

// ---------------------------------------------------------------- ready-made rules, by name

/** A ready-made rule by its id ("daily-budget") or name ("Daily budget"), ignoring case. */
export function findRule(name: string): RuleTemplate | undefined {
  const k = name.trim().toLowerCase();
  return RULES.find((r) => r.id === k || r.name.toLowerCase() === k);
}

function ruleOrThrow(name: string): RuleTemplate {
  const r = findRule(name);
  if (!r) throw new FuseboxError(`No ready-made rule called "${name}". Try one of: ${RULES.map((x) => x.id).join(", ")}.`);
  return r;
}

/** The live fuse id behind a ready-made rule, or an error pointing to Studio for one nobody has taped out yet. */
function liveFuse(name: string): number {
  const r = ruleOrThrow(name);
  if (!r.fuseId) throw new FuseboxError(`"${r.name}" isn't a live fuse yet. Build it in Fuse Studio (no code, proved on every input) and tape it out: ${r.studio}`);
  return r.fuseId;
}

/** The owner's limits for the live rules' fuses; anything left out takes the setup page's default. */
export interface RuleSettings {
  /** Daily budget: the most per UTC day, USD₮0 (default 50) */
  cap?: number;
  /** Payee book: hours a new payee waits before full payments (default 24) */
  coolingOffHours?: number;
  /** Payee book: the most a payee still cooling off can get, USD₮0 (default 2) */
  trialAmount?: number;
  /** Two of three: payments above this many USD₮0 need two approvers (default 20) */
  approvalsAbove?: number;
  /** No double payments: hours the same payment is remembered (default 24) */
  repeatWindowHours?: number;
}

/**
 * A link to Fusebox's wallet setup with these ready-made rules switched on and their limits filled in: the owner
 * opens it, connects a wallet and signs. Only live rules can be installed; any others come back in `toBuild`, each
 * with the Studio link that builds it.
 *
 *   setupLink(["daily-budget", "payee-book-trial", "no-double-pay"], { cap: 20 }).url
 */
export function setupLink(names: string[], settings: RuleSettings = {}, opts: { app?: string } = {}): { url: string | null; rules: RuleTemplate[]; toBuild: RuleTemplate[] } {
  const app = (opts.app ?? "https://usefusebox.com").replace(/\/$/, "");
  const picked = names.map(ruleOrThrow);
  const live = picked.filter((r) => r.fuseId), toBuild = picked.filter((r) => !r.fuseId);
  const int = (v: number | undefined, d: number, lo: number, hi: number, what: string) => {
    const x = v ?? d;
    if (!Number.isInteger(x) || x < lo || x > hi) throw new FuseboxError(`${what} must be a whole number from ${lo} to ${hi}.`);
    return x;
  };
  const parts = [...new Map(live.map((r) => [r.fuseId!, r])).values()].map((r) => {
    if (r.socket === 1) return `${r.fuseId}:${int(settings.cap, 50, 1, 254, "cap")}`;
    if (r.socket === 2) return `${r.fuseId}:${int(settings.coolingOffHours, 24, 0, 255, "coolingOffHours")}:${int(settings.trialAmount, 2, 0, 254, "trialAmount")}`;
    if (r.socket === 4) return `${r.fuseId}:${int(settings.approvalsAbove, 20, 0, 254, "approvalsAbove")}`;
    if (r.socket === 5) return `${r.fuseId}:${int(settings.repeatWindowHours, 24, 1, 254, "repeatWindowHours")}`;
    return `${r.fuseId}`;
  });
  return { url: parts.length ? `${app}/app/new?f=${parts.join(",")}` : null, rules: live, toBuild };
}

/** A client for one Fusebox wallet. */
export class Fusebox {
  readonly wallet: Address;
  readonly public: PublicClient;
  readonly account: Account | null;
  readonly walletClient: WalletClient | null;
  private readonly api: string;
  private meta = new Map<number, { name?: string; summary?: string; rule?: string } | null>();

  constructor(opts: FuseboxOptions = {}) {
    this.wallet = getAddress(opts.wallet ?? ADDRESSES.atlas);
    const rpc = opts.rpc ?? "https://rpc.xlayer.tech";
    const chain = { ...xLayer, rpcUrls: { default: { http: [rpc] } } };
    this.public = opts.publicClient ?? (createPublicClient({ chain, transport: http(rpc), batch: { multicall: true } }) as PublicClient);
    this.account = typeof opts.account === "string" ? privateKeyToAccount(opts.account) : opts.account ?? null;
    this.walletClient = opts.walletClient ?? (this.account ? createWalletClient({ chain, transport: http(rpc), account: this.account }) : null);
    this.api = (opts.api ?? "https://usefusebox.com").replace(/\/$/, "");
  }

  private get W() { return { address: this.wallet, abi: fuseboxWalletAbi } as const; }

  /** Every fuse on the wallet's line, in order. */
  async fuses(): Promise<FuseState[]> {
    const n = Number(await this.public.readContract({ ...this.W, functionName: "fuseCount" }));
    const registry = await this.public.readContract({ ...this.W, functionName: "registry" });
    return Promise.all(Array.from({ length: n }, async (_, i) => {
      const s = await this.public.readContract({ ...this.W, functionName: "slotAt", args: [BigInt(i)] });
      const id = Number(s.fuseId);
      const [f, spent, uri, blown] = await Promise.all([
        this.public.readContract({ address: registry, abi: fuseRegistryAbi, functionName: "fuse", args: [s.fuseId] }),
        this.public.readContract({ ...this.W, functionName: "spentToday", args: [BigInt(i)] }),
        this.meta.has(id) ? Promise.resolve(null) : this.public.readContract({ address: registry, abi: fuseRegistryAbi, functionName: "metadataURI", args: [s.fuseId] }).catch(() => ""),
        s.nState > 0
          ? this.public.readContract({ address: s.processor, abi: tapeoutProcessorAbi, functionName: "step", args: [s.circuitId, s.state, "0x04"] }).then(([, out]) => (Number(BigInt(out === "0x" ? "0x0" : out)) & 1) === 0).catch(() => s.state !== "0x" && BigInt(s.state) !== 0n)
          : Promise.resolve(false),
      ]);
      if (!this.meta.has(id)) this.meta.set(id, uri ? decodeMeta(uri) : null);
      const meta = this.meta.get(id);
      return {
        slot: i, fuseId: id, name: (SHIPPED.has(id) ? SOCKET_NAME[Number(s.socket)] : meta?.name) ?? SOCKET_NAME[Number(s.socket)] ?? `Fuse ${id}`,
        socket: Number(s.socket), circuitId: Number(s.circuitId), processor: s.processor, fee: usd(f.fee), maxFee: usd(s.maxFee),
        settings: { a: Number(s.params.a), b: Number(s.params.b) }, blown, spentToday: usd(spent),
      };
    }));
  }

  /** Balance, prepaid fees, the fuses and whether any is blown, counts and daily budgets. */
  async status(): Promise<WalletStatus> {
    const registry = await this.public.readContract({ ...this.W, functionName: "registry" });
    const [owner, paused, bal, fee, n, ok, no, maxD, maxB, fuses] = await Promise.all([
      this.public.readContract({ ...this.W, functionName: "owner" }),
      this.public.readContract({ ...this.W, functionName: "paused" }),
      this.public.readContract({ address: ADDRESSES.usdt0, abi: erc20, functionName: "balanceOf", args: [this.wallet] }),
      this.public.readContract({ address: registry, abi: fuseRegistryAbi, functionName: "feeBalance", args: [this.wallet] }),
      this.public.readContract({ ...this.W, functionName: "decisionCount" }),
      this.public.readContract({ ...this.W, functionName: "allowedCount" }),
      this.public.readContract({ ...this.W, functionName: "blockedCount" }),
      this.public.readContract({ ...this.W, functionName: "maxDecisionsPerDay" }),
      this.public.readContract({ ...this.W, functionName: "maxBlockedPerDay" }),
      this.fuses(),
    ]);
    return { wallet: this.wallet, owner, paused, balance: usd(bal), feeBalance: usd(fee), decisions: Number(n), paid: Number(ok), stopped: Number(no), limits: { decisionsPerDay: Number(maxD), blockedPerDay: Number(maxB) }, fuses };
  }

  /** Dry-run a USDT0 payment against every fuse: free, read-only, nothing moves. */
  async check(to: string, amount: string | number): Promise<CheckResult> {
    const payee = parseTo(to), amt = parseAmount(amount);
    const [[allowed, status], fuses, block, since, mask] = await Promise.all([
      this.public.readContract({ ...this.W, functionName: "check", args: [ADDRESSES.usdt0, payee, amt] }),
      this.fuses(),
      this.public.getBlockNumber(),
      this.public.readContract({ ...this.W, functionName: "payeeAddedAt", args: [payee] }),
      this.public.readContract({ ...this.W, functionName: "approvalMaskOf", args: [ADDRESSES.usdt0, payee, amt] }),
    ]);
    const a = Number(usd(amt)), hours = since ? (Date.now() / 1000 - Number(since)) / 3600 : 0;
    const approvals = [0, 1, 2].filter((b) => (Number(mask) >> b) & 1).length;
    const verdicts = fuses.map((f, i) => {
      const v = STATUS[status[i]] ?? "failed", pass = v === "pass", { a: p, b: q } = f.settings;
      let why: string;
      if (v === "failed") why = "the circuit call failed, so the fuse fails closed";
      else if (v === "untrusted") why = "TapeOut's processor code changed and isn't attested, so the fuse fails closed";
      else if (!SHIPPED.has(f.fuseId)) { const m = this.meta.get(f.fuseId); why = pass ? "holds" : `refused under its rule${m?.rule ? ` (${m.rule})` : m?.summary ? `: ${m.summary}` : ""}`; }
      else if (f.socket === 1) why = pass ? `within today's cap (${Math.max(0, p - Number(f.spentToday))} of ${p} USDT0 left)` : `${a} USDT0 would pass today's ${p} USDT0 cap (${f.spentToday} spent)`;
      else if (f.socket === 2) why = pass ? (since && hours >= p ? "a saved payee, past its cooling-off" : `saved ${hours.toFixed(1)} h ago and within the ${q} USDT0 trial`) : !since ? "not a saved payee" : `saved ${hours.toFixed(1)} h ago: until ${p} h have passed it can receive at most ${q} USDT0`;
      else if (f.socket === 3) why = f.blown ? "already blown; nothing pays until the owner resets it" : pass ? "not tripped" : "a payment to a stranger trips it, and it stays blown until the owner resets it";
      else if (f.socket === 5) why = pass ? `not a repeat of a payment in the last ${p} h (or the owner cleared one)` : `the same amount to this payee already went out in the last ${p} h; the owner can clear one repeat`;
      else why = pass ? (a > p ? `over ${p} USDT0 and approved by ${approvals} of 3` : `under the ${p} USDT0 approval threshold`) : `over ${p} USDT0: needs two of three approvers, has ${approvals}`;
      return { name: f.name, verdict: v, why };
    });
    const no = verdicts.filter((x) => x.verdict !== "pass");
    // when an approval fuse (socket 4) is among the no's, point at the page where approvers sign this exact payment
    const approvalUrl = !allowed && fuses.some((f, i) => f.socket === 4 && verdicts[i].verdict === "blew") ? `${this.api}/app/approve?wallet=${this.wallet}&to=${payee}&amount=${a}` : undefined;
    const summary = allowed ? `Every fuse holds: the wallet would pay ${a} USDT0 to ${payee}.` : `Stopped: ${no.map((x) => `${x.name} (${x.why})`).join("; ")}. Nothing would move.${approvalUrl && no.length === 1 ? ` Two of the wallet's approvers can sign it at ${approvalUrl}; retry once they have.` : ""}`;
    return { allowed, to: payee, amount: String(a), block: Number(block), fuses: verdicts, summary, approvalUrl };
  }

  /**
   * Pay in USDT0 through the fuses with the agent's key. By default it checks first and doesn't send a payment the
   * fuses would refuse (a refused payment is still recorded and its checks are still paid for). Pass
   * { checkFirst: false } to record the attempt anyway.
   */
  async pay(to: string, amount: string | number, memo: string, opts: { checkFirst?: boolean; notify?: boolean; gasless?: boolean } = {}): Promise<PayResult> {
    if (!this.account || (!opts.gasless && !this.walletClient)) throw new FuseboxError("Read-only client: pass the agent's key as `account` to pay.");
    const payee = parseTo(to), amt = parseAmount(amount);
    if (memo.length > 200) throw new FuseboxError("Keep the memo to one line (200 characters).");
    if (!(await this.public.readContract({ ...this.W, functionName: "isAgent", args: [this.account.address] }))) throw new FuseboxError(`${this.account.address} isn't an agent of ${this.wallet}.`);
    if (opts.checkFirst !== false) {
      const c = await this.check(payee, usd(amt));
      // needsApproval only when signatures alone would let the retry through
      const onlyApproval = !!c.approvalUrl && c.fuses.filter((f) => f.verdict !== "pass").length === 1;
      if (!c.allowed) {
        // only signatures stand between the agent and this payment: tell the approvers' phones (unless asked not to)
        const notified = onlyApproval && opts.notify !== false ? await this.requestApproval(payee, usd(amt), memo).then((r) => r.sent).catch(() => null) : undefined;
        return { paid: false, sent: false, fuses: c.fuses.map(({ name, verdict }) => ({ name, verdict })), summary: `Not sent. ${c.summary}${notified ? ` The approvers' devices were alerted (${notified}).` : ""}`, check: c, needsApproval: onlyApproval ? { url: c.approvalUrl!, notified } : undefined };
      }
    }
    // a decision is charged up front from the prepaid fee balance: say so plainly instead of sending a doomed tx
    const [line, registry] = await Promise.all([this.fuses(), this.public.readContract({ ...this.W, functionName: "registry" })]);
    const per = line.reduce((t, f) => t + Math.min(Number(f.fee), Number(f.maxFee)), 0);
    const have = Number(usd(await this.public.readContract({ address: registry, abi: fuseRegistryAbi, functionName: "feeBalance", args: [this.wallet] })));
    if (have + 1e-9 < per) throw new FuseboxError(`The wallet's prepaid fee balance (${have} USDT0) can't cover one decision (${per.toFixed(6)} USDT0): the owner needs to top it up before the agent can pay.`);
    if (opts.gasless) return this.payGasless(payee, amt, memo);
    if (!this.walletClient) throw new FuseboxError("No wallet client: pass the agent's key as `account`.");
    const args = [ADDRESSES.usdt0, payee, amt, memo] as const;
    const gas = await this.public.estimateContractGas({ ...this.W, functionName: "pay", args, account: this.account }).then((g) => (g * 13n) / 10n).catch(() => 3_000_000n);
    const hash = await this.walletClient.writeContract({ ...this.W, functionName: "pay", args, gas, account: this.account, chain: this.walletClient.chain ?? xLayer });
    const r = await this.public.waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (r.status !== "success") throw new FuseboxError(`The transaction reverted: ${EXPLORER}/tx/${hash}`);
    // Telegram alerts (@FuseboxAlertsBot) for anyone following this wallet; the app reads the decision back from X Layer
    void fetch(`${this.api}/api/telegram/notify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx: hash }), signal: AbortSignal.timeout(8_000) }).catch(() => {});
    return this.resultOf(hash, r.logs, amt, payee);
  }

  /**
   * Sign a payment for FuseboxRelay without sending anything: the agent needs no OKB. Submit the result with
   * payGasless (Fusebox's relayer pays the gas), POST it to <api>/api/relay yourself, or call the relay from any key.
   * The wallet's owner turns gasless on once (owner console → People → Gasless agents).
   */
  async signPayment(to: string, amount: string | number, memo: string, opts: { validFor?: number } = {}): Promise<SignedPayment> {
    if (!this.account?.signTypedData) throw new FuseboxError("Pass the agent's key as `account` to sign payments.");
    const payee = parseTo(to), amt = parseAmount(amount);
    const nonce = await this.public.readContract({ address: ADDRESSES.relay, abi: relayAbi, functionName: "nonces", args: [this.account.address] });
    const deadline = BigInt(Math.floor(Date.now() / 1000) + Math.min(opts.validFor ?? 600, 3600));
    const message = { wallet: this.wallet, token: ADDRESSES.usdt0 as Address, to: payee, amount: amt, memo, nonce, deadline };
    const signature = await this.account.signTypedData({ domain: { name: "FuseboxRelay", version: "1", chainId: xLayer.id, verifyingContract: ADDRESSES.relay }, types: RELAY_TYPES, primaryType: "Pay", message });
    return { kind: "pay", wallet: this.wallet, token: ADDRESSES.usdt0, to: payee, amount: amt.toString(), memo, signer: this.account.address, deadline: deadline.toString(), nonce: nonce.toString(), signature };
  }

  /** Pay without gas: sign the payment and let Fusebox's relayer submit it. Every fuse judges it as usual. */
  async payGasless(to: string, amount: bigint | string | number, memo: string): Promise<PayResult> {
    const payee = parseTo(to), amt = typeof amount === "bigint" ? amount : parseAmount(amount);
    const signed = await this.signPayment(payee, usd(amt), memo);
    const res = await fetch(`${this.api}/api/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(signed), signal: AbortSignal.timeout(60_000) });
    const j = (await res.json().catch(() => ({}))) as { tx?: Hash; error?: string };
    if (!res.ok || !j.tx) throw new FuseboxError(j.error ?? `The relay answered ${res.status}.`);
    const r = await this.public.waitForTransactionReceipt({ hash: j.tx, timeout: 120_000 });
    return this.resultOf(j.tx, r.logs, amt, payee, true);
  }

  private async resultOf(hash: Hash, logs: readonly { address: Address; data: Hex; topics: readonly Hex[] }[], amt: bigint, payee: Address, gasless = false): Promise<PayResult> {
    let d: { decisionId: bigint; allowed: boolean; status: readonly number[]; feePaid: bigint } | undefined;
    for (const l of logs) {
      if (l.address.toLowerCase() !== this.wallet.toLowerCase()) continue;
      try { const ev = decodeEventLog({ abi: fuseboxWalletAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }); if (ev.eventName === "Decision") d = ev.args as unknown as typeof d; } catch { /* another event */ }
    }
    if (!d) throw new FuseboxError(`No decision in the receipt: ${EXPLORER}/tx/${hash}`);
    const names = (await this.fuses()).map((f) => f.name);
    const fuses = d.status.map((s, i) => ({ name: names[i] ?? `Fuse ${i + 1}`, verdict: STATUS[s] ?? "failed" }));
    const blew = fuses.filter((f) => f.verdict !== "pass").map((f) => f.name);
    return {
      paid: d.allowed, sent: true, decisionId: Number(d.decisionId), tx: hash, txUrl: `${EXPLORER}/tx/${hash}`, feePaid: usd(d.feePaid), fuses,
      summary: (d.allowed ? `Paid ${usd(amt)} USDT0 to ${payee} (decision #${d.decisionId}).` : `Stopped by ${blew.join(", ")}: nothing moved (decision #${d.decisionId}).`) + (gasless ? " Gasless: the agent only signed; the relayer paid the gas." : ""),
    };
  }

  /**
   * fetch() for paid APIs (x402). When the URL answers 402 with a Fusebox offer, the price goes through the wallet's
   * fuses like any payment, and only a payment they allow is made; then the request is retried with the proof.
   * `maxPrice` (USDT0) refuses anything dearer without asking the fuses; `dryRun` only reports what they'd say.
   * Use a string or JSON body: a stream can't be sent twice.
   */
  async fetch(input: string | URL, init: RequestInit = {}, opts: { maxPrice?: string | number; dryRun?: boolean; memo?: string } = {}): Promise<FetchResult> {
    const url = String(input);
    const first = await fetch(url, init);
    if (first.status !== 402) return { response: first };
    const offer: PaymentRequired | null = await readPaymentRequired(first);
    if (!offer) throw new FuseboxError(`${url} answered 402 without an x402 offer.`);
    const req: PaymentRequirements | undefined = pickFusebox(offer);
    if (!req) throw new FuseboxError(`${url} doesn't take Fusebox payments; it offers ${offer.accepts.map((a) => `${a.scheme} on ${a.network}`).join(", ") || "nothing"}.`);
    const price = usd(BigInt(req.amount)), payTo = getAddress(req.payTo.toLowerCase()), resource = offer.resource?.url ?? url;
    const base = { price, payTo, resource };
    if (opts.maxPrice !== undefined && Number(price) > Number(opts.maxPrice)) {
      return { response: first, payment: { ...base, paid: false, summary: `Not paid: ${url} costs ${price} USDT0, over the ${opts.maxPrice} USDT0 you allowed.` } };
    }
    if (opts.dryRun || !this.account) {
      const c = await this.check(payTo, price);
      const why = c.allowed ? `the fuses would pay ${price} USDT0 to ${payTo} for it` : c.summary;
      return { response: first, payment: { ...base, paid: false, check: c, fuses: c.fuses.map(({ name, verdict }) => ({ name, verdict })), summary: `${opts.dryRun ? "Dry run" : "Read-only client"}: ${url} costs ${price} USDT0; ${why}` } };
    }
    const memo = opts.memo ? `${memoFor(req, resource).split(" ").slice(0, 2).join(" ")} ${opts.memo}`.slice(0, 200) : memoFor(req, resource);
    const p = await this.pay(payTo, price, memo);
    if (!p.paid || !p.tx) return { response: first, payment: { ...base, paid: false, fuses: p.fuses, summary: `Not paid for ${url}: ${p.summary}`, needsApproval: p.needsApproval, tx: p.tx, txUrl: p.txUrl, decisionId: p.decisionId } };
    // the proof is signed by the agent that paid, so nobody watching the chain can redeem it first
    const signature = await this.walletClient!.signMessage({ account: this.account!, message: proofMessage(String(req.extra?.nonce ?? ""), p.tx) });
    const payload: PaymentPayload = { x402Version: X402_VERSION, resource: offer.resource, accepted: req, payload: { wallet: this.wallet, transaction: p.tx, decisionId: p.decisionId, signature } };
    const headers = new Headers(init.headers);
    headers.set(HEADER.signature, encodeHeader(payload));
    if (offer.x402Version < 2) headers.set(HEADER.v1Payment, encodeHeader(payload));
    const second = await fetch(url, { ...init, headers });
    const raw = second.headers.get(HEADER.response) ?? second.headers.get(HEADER.v1Response);
    let settlement: SettleResponse | undefined; try { settlement = raw ? decodeHeader<SettleResponse>(raw) : undefined; } catch { /* the seller sent no readable receipt */ }
    const ok = second.ok;
    return {
      response: second,
      payment: { ...base, paid: ok, fuses: p.fuses, tx: p.tx, txUrl: p.txUrl, decisionId: p.decisionId, settlement,
        summary: ok ? `Paid ${price} USDT0 to ${payTo} for ${url} (decision #${p.decisionId}).` : `Paid ${price} USDT0 (decision #${p.decisionId}) but ${url} answered ${second.status}: ${(await readPaymentRequired(second))?.error ?? "no reason given"}.` },
    };
  }

  /**
   * As the agent: ask the wallet's approvers to sign off a payment an approval fuse is holding. Signed with the agent's
   * key; Fusebox checks it on X Layer and alerts every approver who turned on alerts. pay() does this for you when
   * signatures are all that stand in the way.
   */
  async requestApproval(to: string, amount: string | number, memo = ""): Promise<{ seats: number; sent: number; url: string }> {
    if (!this.walletClient || !this.account) throw new FuseboxError("Pass the agent's key as `account` to ask for approval.");
    const payee = parseTo(to), a = usd(parseAmount(amount)), m = memo.slice(0, 200), issued = Math.floor(Date.now() / 1000);
    const message = `Fusebox approval request\nWallet: ${this.wallet}\nTo: ${payee}\nAmount: ${a} USDT0\nMemo: ${m}\nIssued: ${issued}`;
    const signature = await this.walletClient.signMessage({ account: this.account, message });
    const r = await fetch(`${this.api}/api/push/notify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: this.wallet, to: payee, amount: a, memo: m, issued, signature }), signal: AbortSignal.timeout(20_000) });
    const j = (await r.json().catch(() => ({}))) as { seats?: number; sent?: number; url?: string; error?: string };
    if (!r.ok) throw new FuseboxError(j.error ?? `Couldn't reach the approvers (${r.status}).`);
    return { seats: j.seats ?? 0, sent: j.sent ?? 0, url: j.url ?? "" };
  }

  /** As an approver: sign off this exact payment (payee and amount) for Two of Three. */
  async approve(to: string, amount: string | number): Promise<Hash> {
    if (!this.walletClient || !this.account) throw new FuseboxError("Pass the approver's key as `account` to approve.");
    const hash = await this.walletClient.writeContract({ ...this.W, functionName: "approvePayment", args: [ADDRESSES.usdt0, parseTo(to), parseAmount(amount)], account: this.account, chain: this.walletClient.chain ?? xLayer });
    await this.public.waitForTransactionReceipt({ hash });
    return hash;
  }

  /** As the agent, an approver or the owner: stop every payment now (only the owner can undo it). */
  async freeze(): Promise<Hash> {
    if (!this.walletClient || !this.account) throw new FuseboxError("Pass a key as `account` to freeze.");
    const hash = await this.walletClient.writeContract({ ...this.W, functionName: "freeze", account: this.account, chain: this.walletClient.chain ?? xLayer });
    await this.public.waitForTransactionReceipt({ hash });
    return hash;
  }

  /** Payments waiting on `approver`'s signature, across every Fusebox wallet where they hold a seat. */
  async pending(approver: string): Promise<PendingApproval[]> {
    const a = parseTo(approver);
    const r = await fetch(`${this.api}/api/approvals?approver=${a}`);
    if (!r.ok) throw new FuseboxError(`Approvals unavailable (${r.status}).`);
    const j = (await r.json()) as { open: (Omit<PendingApproval, "signed" | "url"> & { mask: number })[] };
    return j.open.map(({ mask, ...x }) => ({ ...x, signed: [0, 1, 2].filter((i) => (mask >> i) & 1).length, url: `${this.api}/app/approve?wallet=${x.wallet}&to=${x.to}&amount=${x.amount}` }));
  }

  /** The wallet's decisions, oldest first, from Fusebox's indexed log (X Layer RPCs cap log ranges). */
  async history(): Promise<Decision[]> {
    const r = await fetch(`${this.api}/api/wallet/${this.wallet}/history`);
    if (!r.ok) throw new FuseboxError(`History unavailable (${r.status}).`);
    const j = (await r.json()) as { names: string[]; rows: { id: number; t: number; to: Address; a: number; ok: boolean; s: number[]; f: number }[] };
    return j.rows.map((x) => ({ id: x.id, time: x.t, to: x.to, amount: String(x.a), paid: x.ok, fee: String(x.f), fuses: x.s.map((s, i) => ({ name: x.s.length === j.names.length ? j.names[i] : `Fuse ${i + 1}`, verdict: STATUS[s] ?? "failed" })) }));
  }

  /** Call `onDecision` for every new decision as it lands on X Layer. Returns a function that stops watching. */
  watch(onDecision: (d: Decision) => void, opts: { pollingInterval?: number } = {}): () => void {
    let names: string[] = [];
    void this.fuses().then((f) => { names = f.map((x) => x.name); }).catch(() => {});
    return this.public.watchContractEvent({
      address: this.wallet, abi: fuseboxWalletAbi, eventName: "Decision", poll: true, pollingInterval: opts.pollingInterval ?? 4000,
      onLogs: (logs) => {
        for (const l of logs) {
          const a = l.args as { decisionId: bigint; to: Address; amount: bigint; allowed: boolean; status: readonly number[]; feePaid: bigint };
          onDecision({ id: Number(a.decisionId), time: Math.floor(Date.now() / 1000), to: a.to, amount: usd(a.amount), paid: a.allowed, fee: usd(a.feePaid), tx: l.transactionHash ?? undefined, fuses: a.status.map((s, i) => ({ name: names[i] ?? `Fuse ${i + 1}`, verdict: STATUS[s] ?? "failed" })) });
        }
      },
    });
  }
}

function parseTo(to: string): Address {
  if (!isAddress(to, { strict: false })) throw new FuseboxError(`"${to}" isn't a valid 0x address.`);
  return getAddress(to.toLowerCase());
}
function parseAmount(a: string | number): bigint {
  const s = String(a);
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(s) || Number(s) <= 0) throw new FuseboxError(`"${s}" isn't an amount above 0 with up to 6 decimals.`);
  return parseUnits(s, 6);
}
