#!/usr/bin/env node
// fusebox-mcp: MCP tools for an AI agent that pays through a Fusebox wallet on X Layer.
//   fusebox_check   dry-run a payment against every fuse (free, read-only)
//   fusebox_pay     pay through the fuses with the agent key (needs FUSEBOX_AGENT_KEY; gasless through FuseboxRelay);
//                   a payee the web check flags is refused before signing (FUSEBOX_WEB_CHECK=0 turns that off)
//   fusebox_status  the wallet's balance, fee balance, fuses and today's spend
//   fusebox_fetch   fetch a URL; if it asks for payment (x402), pay its price through the fuses, then retry
//   fusebox_preflight  check a payment against any line of TapeOut circuits, for any wallet (free, read-only)
//   fusebox_payee_check  what the open web says about a payee address (Exa web search; advisory, never approves)
//   fusebox_spender_check  before an allowance, approval for all, permit or contract call: who gets the power, and what
//                   the web and X Layer say about them (Exa; advisory, never approves)
//   fusebox_invoice_check  is an invoice's payment address on the vendor's own website? (Exa, that domain only; advisory)
// Env: FUSEBOX_WALLET (default: Atlas, the public demo wallet), FUSEBOX_AGENT_KEY (optional; without it the
// server is read-only), FUSEBOX_RPC (default https://rpc.xlayer.tech), FUSEBOX_GASLESS (unset: pay gasless through
// FuseboxRelay whenever the agent key holds no gas and the owner turned gasless on; "1" always; "0" never).
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createPublicClient, createWalletClient, decodeEventLog, defineChain, formatUnits, getAddress, http, isAddress, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const ABI = JSON.parse(readFileSync(new URL("./abi.json", import.meta.url), "utf8"));
/** Fuse Studio's ready-made rules (synced from the app by web/scripts/sync-rules.mjs) */
const RULES = JSON.parse(readFileSync(new URL("./rules.json", import.meta.url), "utf8"));
const findRule = (name) => { const k = String(name).trim().toLowerCase(); return RULES.find((r) => r.id === k || r.name.toLowerCase() === k); };
const ruleOrThrow = (name) => { const r = findRule(name); if (!r) throw new Error(`No ready-made rule called "${name}". Try one of: ${RULES.map((x) => x.id).join(", ")}.`); return r; };
const ATLAS = "0x0Db0457715a6445D8a65F820d717a6B39Be66800";
const USDT0 = "0x779Ded0c9e1022225f8E0630b35a9b54bE713736";
const RPC = process.env.FUSEBOX_RPC || "https://rpc.xlayer.tech";
const WALLET = getAddress(process.env.FUSEBOX_WALLET || ATLAS);
const KEY = process.env.FUSEBOX_AGENT_KEY;
const EXPLORER = "https://www.oklink.com/xlayer";
const APP = process.env.FUSEBOX_APP || "https://usefusebox.com";
/** FuseboxRelay: the agent signs a payment, Fusebox's relayer sends it and pays the gas; the fuses judge it as usual. */
const RELAY = "0x30c5267870bA23e6C748a7F6a4Dd353982B66D9d";
const GASLESS = process.env.FUSEBOX_GASLESS;
const RELAY_ABI = [{ type: "function", name: "nonces", stateMutability: "view", inputs: [{ name: "signer", type: "address" }], outputs: [{ type: "uint256" }] }];
const PAY_TYPES = { Pay: [{ name: "wallet", type: "address" }, { name: "token", type: "address" }, { name: "to", type: "address" }, { name: "amount", type: "uint256" }, { name: "memo", type: "string" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
/** where the wallet's approvers sign this exact payment (Two of Three) */
const approvalUrl = (to, amount) => `${APP}/app/approve?wallet=${WALLET}&to=${to}&amount=${amount}`;
const chain = defineChain({ id: 196, name: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } });
const pub = createPublicClient({ chain, transport: http(RPC), batch: { multicall: true } });
const agent = KEY ? privateKeyToAccount(KEY.startsWith("0x") ? KEY : `0x${KEY}`) : null;
const signer = agent ? createWalletClient({ chain, transport: http(RPC), account: agent }) : null;
const erc20 = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }];
const SOCKET = { 1: ["daily-cap", "Daily Cap"], 2: ["payee-guard", "Payee Guard"], 3: ["breaker", "Breaker"], 4: ["approval-2of3", "Two of Three"], 5: ["repeat-guard", "Repeat Guard"] };
const STATUS = ["pass", "blew", "failed", "untrusted"];
const W = { address: WALLET, abi: ABI.wallet };
const usd = (v) => formatUnits(v, 6);

async function fuses() {
  const n = Number(await pub.readContract({ ...W, functionName: "fuseCount" }));
  return Promise.all(Array.from({ length: n }, async (_, i) => {
    const s = await pub.readContract({ ...W, functionName: "slotAt", args: [BigInt(i)] });
    const registry = await pub.readContract({ ...W, functionName: "registry" });
    const [spent, fee] = await Promise.all([
      pub.readContract({ ...W, functionName: "spentToday", args: [BigInt(i)] }),
      pub.readContract({ address: registry, abi: ABI.registry, functionName: "feeOf", args: [s.fuseId] }).catch(() => s.maxFee),
    ]);
    const [key, name] = SOCKET[Number(s.socket)] ?? [`socket-${s.socket}`, `Fuse ${i + 1}`];
    // what a check of this fuse costs: the lower of the designer's fee and the one the owner accepted
    const feeCap = Number(usd(fee < s.maxFee ? fee : s.maxFee));
    return { slot: i, key, name, circuitId: Number(s.circuitId), processor: s.processor, a: Number(s.params.a), b: Number(s.params.b), latched: s.nState > 0 && s.state !== "0x" && BigInt(s.state) !== 0n, spentToday: Number(usd(spent)), feeCap };
  }));
}

/** Why each fuse answered the way it did, in plain words. */
async function explain(fs, status, to, amount) {
  const [since, mask] = await Promise.all([
    pub.readContract({ ...W, functionName: "payeeAddedAt", args: [to] }),
    pub.readContract({ ...W, functionName: "approvalMaskOf", args: [USDT0, to, amount] }),
  ]);
  const amt = Number(usd(amount)), hours = since ? (Date.now() / 1000 - Number(since)) / 3600 : 0;
  const approvals = [0, 1, 2].filter((b) => (Number(mask) >> b) & 1).length;
  return fs.map((f, i) => {
    const st = STATUS[status[i]] ?? "failed", ok = st === "pass";
    let why;
    if (st === "failed") why = "the circuit call failed, so the fuse fails closed";
    else if (st === "untrusted") why = "TapeOut's processor code changed and isn't attested, so the fuse fails closed";
    else if (f.key === "daily-cap") why = ok ? `within today's cap (${Math.max(0, f.a - f.spentToday)} of ${f.a} USDT0 left)` : `${amt} USDT0 would pass today's ${f.a} USDT0 cap (${f.spentToday} spent)`;
    else if (f.key === "payee-guard") why = ok ? (since && hours >= f.a ? "a saved payee, past its cooling-off" : `saved ${hours.toFixed(1)} h ago, still cooling off, but ${amt} USDT0 is within the ${f.b} USDT0 trial`) : !since ? "not a saved payee" : `saved ${hours.toFixed(1)} h ago and still cooling off (${f.a} h); ${amt} USDT0 is over the ${f.b} USDT0 trial`;
    else if (f.key === "breaker") why = f.latched ? "already blown; nothing pays until the owner resets it" : ok ? "not tripped" : "a payment to a stranger trips it, and it stays blown until the owner resets it";
    else if (f.key === "approval-2of3") why = ok ? (amt > f.a ? `over ${f.a} USDT0 and approved by ${approvals} of 3` : `under the ${f.a} USDT0 approval threshold`) : `over ${f.a} USDT0: needs two of three approvers, has ${approvals}`;
    else if (f.key === "repeat-guard") why = ok ? `not a repeat of a payment in the last ${f.a} h (or the owner cleared one)` : `the same amount to this payee already went out in the last ${f.a} h; the owner can clear one repeat`;
    return { fuse: f.name, circuit: `#${f.circuitId}`, verdict: ok ? "holds" : "blew", why };
  });
}

const parseTo = (to) => { if (!isAddress(to, { strict: false })) throw new Error(`"${to}" isn't a valid 0x address.`); return getAddress(to.toLowerCase()); };
const parseAmount = (a) => { if (!/^\d{1,9}(\.\d{1,6})?$/.test(String(a)) || Number(a) <= 0) throw new Error(`"${a}" isn't an amount above 0 with up to 6 decimals.`); return parseUnits(String(a), 6); };
const text = (obj, summary) => ({ content: [{ type: "text", text: `${summary}\n\n${JSON.stringify(obj, null, 2)}` }], structuredContent: obj });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: e.message || String(e) }] });

/** Dry-run a payment against every fuse, with the reasons. */
async function checkPayment(to, amount) {
  const payee = parseTo(to), amt = parseAmount(amount);
  const [[allowed, status], fs, block] = await Promise.all([pub.readContract({ ...W, functionName: "check", args: [USDT0, payee, amt] }), fuses(), pub.getBlockNumber()]);
  const verdicts = await explain(fs, status, payee, amt);
  const no = verdicts.filter((v) => v.verdict === "blew");
  const needs = !allowed && fs.some((f, i) => f.key === "approval-2of3" && verdicts[i].verdict === "blew");
  const summary = allowed ? `Every fuse holds: the wallet would pay ${amount} USDT0 to ${payee}.` : `Stopped: ${no.map((v) => `${v.fuse} (${v.why})`).join("; ")}. Nothing would move.${needs && no.length === 1 ? ` Two of the wallet's approvers can sign this exact payment at ${approvalUrl(payee, amount)}; retry once they have.` : ""}`;
  return { allowed, summary, out: { allowed, wallet: WALLET, to: payee, amount, block: Number(block), fuses: verdicts, ...(needs ? { approval_url: approvalUrl(payee, amount) } : {}) } };
}

/** Pay through the fuses with the agent key: every fuse decides in the transaction. */
async function payThrough(to, amount, memo) {
  if (!signer) throw new Error("This server is read-only: set FUSEBOX_AGENT_KEY to the agent's private key to pay.");
  const payee = parseTo(to), amt = parseAmount(amount);
  // Ask the web about the payee first (Exa, through Fusebox): a flagged payee is refused before anything is signed.
  // Stricter only: unknown, seen or an unavailable check change nothing. FUSEBOX_WEB_CHECK=0 turns it off.
  if (process.env.FUSEBOX_WEB_CHECK !== "0") {
    const web = await fetch(`${APP}/api/payee-check?address=${payee}&brief=1`, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (web?.status === "flagged") throw new Error(`Not paid, and nothing was signed: the payee web check flagged ${payee}. ${web.reason ?? web.headline} Ask your owner before paying this address.`);
  }
  if (!(await pub.readContract({ ...W, functionName: "isAgent", args: [agent.address] }))) throw new Error(`${agent.address} isn't an agent of ${WALLET}.`);
  // decisions are charged from the prepaid fee balance: explain an empty one instead of sending a doomed tx
  const registry = await pub.readContract({ ...W, functionName: "registry" });
  const [fee, slots] = await Promise.all([pub.readContract({ address: registry, abi: ABI.registry, functionName: "feeBalance", args: [WALLET] }), fuses()]);
  const per = slots.reduce((t, f) => t + Number(f.feeCap ?? 0), 0);
  if (per > 0 && Number(usd(fee)) + 1e-9 < per) throw new Error(`The wallet's prepaid fee balance (${usd(fee)} USDT0) can't cover one decision (${per.toFixed(6)} USDT0): ask the owner to top it up.`);
  const gasless = await useGasless();
  const hash = gasless ? await relayed(payee, amt, memo) : await signer.writeContract({ ...W, functionName: "pay", args: [USDT0, payee, amt, memo], gas: 3_000_000n });
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (r.status !== "success") throw new Error(`The transaction reverted: ${EXPLORER}/tx/${hash}`);
  // Telegram alerts (@FuseboxAlertsBot) for anyone following this wallet (the relay route already sends them)
  if (!gasless) fetch(`${APP}/api/telegram/notify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx: hash }), signal: AbortSignal.timeout(8_000) }).catch(() => {});
  let d;
  for (const l of r.logs) { if (l.address.toLowerCase() !== WALLET.toLowerCase()) continue; try { const ev = decodeEventLog({ abi: ABI.wallet, data: l.data, topics: l.topics }); if (ev.eventName === "Decision") d = ev.args; } catch {} }
  const fs = await fuses();
  const verdicts = fs.map((f, i) => ({ fuse: f.name, verdict: STATUS[d.status[i]] === "pass" ? "holds" : "blew" }));
  const blew = verdicts.filter((v) => v.verdict === "blew").map((v) => v.fuse);
  const needs = !d.allowed && fs.some((f, i) => f.key === "approval-2of3" && verdicts[i].verdict === "blew");
  // only signatures stand in the way: alert the approvers' devices (signed with the agent key, checked by Fusebox)
  const notified = needs && blew.length === 1 ? await requestApproval(payee, amount, memo).catch(() => null) : undefined;
  const out = { paid: d.allowed, decision: Number(d.decisionId), to: payee, amount, memo, fuses: verdicts, feePaid: usd(d.feePaid), tx: `${EXPLORER}/tx/${hash}`, hash, ...(needs ? { approval_url: approvalUrl(payee, amount), approvers_alerted: notified ?? null } : {}) };
  const summary = d.allowed ? `Paid ${amount} USDT0 to ${payee} (decision #${out.decision}). Fees ${out.feePaid} USDT0. ${out.tx}`
    : `Stopped by ${blew.join(", ")}: nothing moved (decision #${out.decision}). ${needs && blew.length === 1 ? `It needs two of the wallet's approvers: they can sign at ${out.approval_url}, then retry.` : "Ask the wallet's owner before trying again."} ${out.tx}`;
  if (gasless) { out.gasless = true; return { paid: d.allowed, hash, decision: Number(d.decisionId), out, summary: `${summary} (Gasless: the agent signed, Fusebox's relayer paid the gas.)` }; }
  return { paid: d.allowed, hash, decision: Number(d.decisionId), out, summary };
}

/** Pay gasless? Always with FUSEBOX_GASLESS=1, never with 0; otherwise when the owner turned it on and the agent has no gas. */
async function useGasless() {
  if (GASLESS === "0") return false;
  const on = await pub.readContract({ ...W, functionName: "isAgent", args: [RELAY] }).catch(() => false);
  if (!on) {
    if (GASLESS === "1") throw new Error("Gasless is off for this wallet: its owner turns it on in the owner console (People → Gasless agents).");
    return false;
  }
  return GASLESS === "1" || (await pub.getBalance({ address: agent.address })) < 100_000_000_000_000n; // under 0.0001 OKB
}

/** Sign the payment with the agent key (EIP-712) and let Fusebox's relayer submit it to FuseboxRelay. */
async function relayed(payee, amt, memo) {
  const nonce = await pub.readContract({ address: RELAY, abi: RELAY_ABI, functionName: "nonces", args: [agent.address] });
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const signature = await agent.signTypedData({ domain: { name: "FuseboxRelay", version: "1", chainId: 196, verifyingContract: RELAY }, types: PAY_TYPES, primaryType: "Pay", message: { wallet: WALLET, token: USDT0, to: payee, amount: amt, memo, nonce, deadline } });
  const res = await fetch(`${APP}/api/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "pay", wallet: WALLET, token: USDT0, to: payee, amount: amt.toString(), memo, signer: agent.address, deadline: deadline.toString(), signature }), signal: AbortSignal.timeout(60_000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.tx) throw new Error(j.error ?? `Fusebox's relay answered ${res.status}.`);
  return j.tx;
}

/** Ask the wallet's approvers to sign off a held payment: Fusebox verifies the agent's signature and pushes alerts. */
async function requestApproval(to, amount, memo) {
  const issued = Math.floor(Date.now() / 1000), m = String(memo ?? "").slice(0, 200);
  const message = `Fusebox approval request\nWallet: ${WALLET}\nTo: ${getAddress(to)}\nAmount: ${amount} USDT0\nMemo: ${m}\nIssued: ${issued}`;
  const signature = await signer.signMessage({ message });
  const r = await fetch(`${APP}/api/push/notify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: WALLET, to: getAddress(to), amount, memo: m, issued, signature }), signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `notify ${r.status}`);
  return j.sent ?? 0;
}

// x402: a seller answers 402 with a PAYMENT-REQUIRED header (base64 JSON) listing a "fusebox" option on eip155:196;
// the wallet pays it through the fuses with the seller's nonce in the memo, and the retry carries the transaction.
const b64json = (v) => Buffer.from(JSON.stringify(v), "utf8").toString("base64");
const unb64json = (v) => JSON.parse(Buffer.from(v, "base64").toString("utf8"));
async function offerOf(res) {
  const h = res.headers.get("payment-required");
  if (h) { try { return unb64json(h); } catch {} }
  try { const j = await res.clone().json(); if (Array.isArray(j.accepts)) return { ...j, accepts: j.accepts.map((a) => ({ ...a, amount: a.amount ?? a.maxAmountRequired, extra: a.extra ?? {} })) }; } catch {}
  return null;
}
const excerpt = async (res) => { const t = await res.text().catch(() => ""); return t.length > 4000 ? t.slice(0, 4000) + "…" : t; };

const server = new McpServer({ name: "fusebox", version: "0.9.0" });

server.registerTool("fusebox_check", {
  title: "Check a payment against the fuses",
  description: `Dry-run a USDT0 payment from the Fusebox wallet ${WALLET} on X Layer. Every fuse (TapeOut circuits) answers yes or no, with the reason. Free and read-only; nothing moves. Call this before fusebox_pay: a blocked payment still costs fees and can blow the Breaker.`,
  inputSchema: { to: z.string().describe("Payee address (0x…)"), amount: z.string().describe("Amount in USDT0, e.g. \"2.5\"") },
}, async ({ to, amount }) => {
  try {
    const c = await checkPayment(to, amount);
    return text(c.out, c.summary);
  } catch (e) { return fail(e); }
});

server.registerTool("fusebox_pay", {
  title: "Pay through the fuses",
  description: `Ask the Fusebox wallet ${WALLET} to pay in USDT0 on X Layer. Every fuse decides in the same transaction; the money moves only if all of them say yes. The memo is recorded on-chain but no fuse reads it. Requires FUSEBOX_AGENT_KEY. If the owner turned gasless on and the agent key holds no OKB, the agent only signs and Fusebox's relayer pays the gas (FUSEBOX_GASLESS=1 forces it, 0 turns it off). Before signing, the payee goes through the payee web check (Exa): a flagged address is refused and nothing is signed. Paying an invoice? Pass vendor (the website or email on the invoice) and the result includes whether the address appears on the vendor's own site; that part only warns.`,
  inputSchema: { to: z.string().describe("Payee address (0x…)"), amount: z.string().describe("Amount in USDT0, e.g. \"0.05\""), memo: z.string().max(200).describe("One line: what this payment is for"), vendor: z.string().max(300).optional().describe("Optional, for an invoice: the vendor's website, email or domain as the invoice gives it") },
}, async ({ to, amount, memo, vendor }) => {
  try {
    // an invoice's vendor: is the address on their own site? Read before signing, reported with the result; it warns only
    const inv = vendor && isAddress(to, { strict: false }) && process.env.FUSEBOX_WEB_CHECK !== "0" ? await invoiceCheck(to, vendor).catch(() => null) : null;
    const p = await payThrough(to, amount, memo);
    if (inv) { p.out.invoice_check = { status: inv.status, domain: inv.domain, headline: inv.headline, pages: inv.pages.map((x) => x.url) }; p.summary += `\nInvoice check (${inv.domain}): ${inv.headline}`; }
    return text(p.out, p.summary);
  } catch (e) { return fail(e); }
});

server.registerTool("fusebox_status", {
  title: "Wallet status",
  description: `The Fusebox wallet ${WALLET}: USDT0 balance, prepaid fee balance, each fuse and whether it's blown, today's spend, and decision counts.`,
  inputSchema: {},
}, async () => {
  try {
    const registry = await pub.readContract({ ...W, functionName: "registry" });
    const [bal, fee, paused, n, ok, no, fs] = await Promise.all([
      pub.readContract({ address: USDT0, abi: erc20, functionName: "balanceOf", args: [WALLET] }),
      pub.readContract({ address: registry, abi: ABI.registry, functionName: "feeBalance", args: [WALLET] }),
      pub.readContract({ ...W, functionName: "paused" }),
      pub.readContract({ ...W, functionName: "decisionCount" }), pub.readContract({ ...W, functionName: "allowedCount" }), pub.readContract({ ...W, functionName: "blockedCount" }),
      fuses(),
    ]);
    const out = { wallet: WALLET, agent: agent?.address ?? null, balance: usd(bal), feeBalance: usd(fee), paused, decisions: Number(n), paid: Number(ok), stopped: Number(no),
      fuses: fs.map((f) => ({ fuse: f.name, circuit: `#${f.circuitId} on ${f.processor}`, blown: f.latched, ...(f.key === "daily-cap" ? { spentToday: f.spentToday, cap: f.a } : {}) })) };
    const blown = fs.filter((f) => f.latched).map((f) => f.name);
    return text(out, `${out.balance} USDT0 in the wallet, ${out.feeBalance} USDT0 of prepaid fees. ${paused ? "Paused by the owner." : blown.length ? `${blown.join(", ")} blown: nothing pays until the owner resets it.` : "Every fuse is closed."}`);
  } catch (e) { return fail(e); }
});

/** What a paid fetch may cost when the caller sets no max_price (USDT0); FUSEBOX_MAX_PRICE changes it. */
const DEFAULT_MAX_PRICE = process.env.FUSEBOX_MAX_PRICE || "0.10";

/** Paid fetches go to public hosts only: a prompt can't point the agent at localhost or the LAN (set FUSEBOX_ALLOW_PRIVATE_URLS=1 for local tests). */
function assertPublicUrl(raw) {
  const u = new URL(raw);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${raw}: only http(s) URLs can be fetched.`);
  if (process.env.FUSEBOX_ALLOW_PRIVATE_URLS === "1") return;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)?.slice(1).map(Number);
  const privateV4 = v4 && (v4[0] === 10 || v4[0] === 127 || v4[0] === 0 || (v4[0] === 169 && v4[1] === 254) || (v4[0] === 172 && v4[1] >= 16 && v4[1] <= 31) || (v4[0] === 192 && v4[1] === 168) || (v4[0] === 100 && v4[1] >= 64 && v4[1] <= 127));
  const privateV6 = h.includes(":") && (h === "::1" || h === "::" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith("::ffff:"));
  const localName = h === "localhost" || /\.(localhost|local|internal|lan|home\.arpa)$/.test(h) || !h.includes(".") && !h.includes(":");
  if (privateV4 || privateV6 || localName) throw new Error(`${raw} is a private or local address; paid fetches go to public hosts only.`);
}

server.registerTool("fusebox_fetch", {
  title: "Fetch a URL, paying for it through the fuses if it asks (x402)",
  description: `Fetch a URL. If it answers 402 with an x402 offer that takes Fusebox payments (scheme "fusebox" on X Layer, in USDT0), the price is paid from the Fusebox wallet ${WALLET} only if every fuse allows it, then the request is retried with the proof and the response comes back. A refused price moves nothing. It pays at most max_price (default ${DEFAULT_MAX_PRICE} USDT0 when you don't set one), only to public hosts. Use dry_run to see the price and the fuses' answer without paying. Without FUSEBOX_AGENT_KEY it behaves as a dry run.`,
  inputSchema: {
    url: z.string().url().describe("The URL to fetch"),
    method: z.enum(["GET", "POST"]).optional().describe("Default GET"),
    body: z.string().max(20000).optional().describe("Request body for POST (sent as-is)"),
    content_type: z.string().optional().describe("Content-Type for the body, default application/json"),
    max_price: z.string().optional().describe(`Most you'll pay for this call, in USDT0, e.g. "0.05". Default ${DEFAULT_MAX_PRICE}`),
    dry_run: z.boolean().optional().describe("Only report the price and what the fuses would say"),
  },
}, async ({ url, method = "GET", body, content_type, max_price, dry_run }) => {
  try {
    assertPublicUrl(url);
    const cap = max_price ?? DEFAULT_MAX_PRICE;
    const init = { method, redirect: "error", ...(body !== undefined ? { body, headers: { "content-type": content_type || "application/json" } } : {}) };
    const first = await fetch(url, init);
    if (first.status !== 402) return text({ url, status: first.status, paid: false, body: await excerpt(first) }, `${url} answered ${first.status} without asking for payment.`);
    const offer = await offerOf(first);
    if (!offer) throw new Error(`${url} answered 402 without an x402 offer.`);
    const req = offer.accepts.find((a) => a.scheme === "fusebox" && a.network === "eip155:196" && String(a.asset).toLowerCase() === USDT0.toLowerCase());
    if (!req) throw new Error(`${url} doesn't take Fusebox payments; it offers ${offer.accepts.map((a) => `${a.scheme} on ${a.network}`).join(", ") || "nothing"}.`);
    const price = usd(BigInt(req.amount)), payTo = parseTo(req.payTo);
    const base = { url, price, pay_to: payTo, resource: offer.resource?.url ?? url };
    if (dry_run || !signer) {
      const c = await checkPayment(payTo, price);
      return text({ ...base, paid: false, dry_run: true, check: c.out }, `${dry_run ? "Dry run" : "Read-only"}: ${url} costs ${price} USDT0 to ${payTo}. ${c.allowed ? "Every fuse would allow it." : c.summary}`);
    }
    const c = await checkPayment(payTo, price);
    if (!c.allowed) return text({ ...base, paid: false, check: c.out }, `Not paid for ${url}: ${c.summary}`);
    // the fuses would allow it; the caller's own price limit still applies
    if (Number(price) > Number(cap)) return text({ ...base, paid: false, max_price: cap }, `Not paid: ${url} costs ${price} USDT0, over your ${cap} USDT0 limit${max_price === undefined ? " (the default; pass max_price to pay more)" : ""}.`);
    let where = base.resource; try { const u = new URL(base.resource); where = u.host + u.pathname; } catch {}
    const p = await payThrough(payTo, price, `x402 ${String(req.extra?.nonce ?? "")} ${where}`.slice(0, 200));
    if (!p.paid) return text({ ...base, paid: false, payment: p.out }, `Not paid for ${url}: ${p.summary}`);
    // signed by the agent that paid, so nobody watching the chain can redeem the payment first
    const signature = await signer.signMessage({ message: `Fusebox x402 payment\nnonce: ${String(req.extra?.nonce ?? "")}\ntransaction: ${String(p.hash).toLowerCase()}` });
    const proof = b64json({ x402Version: 2, resource: offer.resource, accepted: req, payload: { wallet: WALLET, transaction: p.hash, decisionId: p.decision, signature } });
    const second = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), "PAYMENT-SIGNATURE": proof, ...(offer.x402Version < 2 ? { "X-PAYMENT": proof } : {}) } });
    let settlement; try { const h = second.headers.get("payment-response") ?? second.headers.get("x-payment-response"); settlement = h ? unb64json(h) : undefined; } catch {}
    const out = { ...base, paid: second.ok, status: second.status, decision: p.decision, tx: p.out.tx, fuses: p.out.fuses, settlement, body: await excerpt(second) };
    return text(out, second.ok ? `Paid ${price} USDT0 to ${payTo} for ${url} (decision #${p.decision}); it answered ${second.status}. ${p.out.tx}` : `Paid ${price} USDT0 (decision #${p.decision}) but ${url} answered ${second.status}. ${p.out.tx}`);
  } catch (e) { return fail(e); }
});

server.registerTool("fusebox_rules", {
  title: "List Fuse Studio's ready-made rules",
  description: "Fuse Studio's library of ready-made payment rules (13 common agent policies: daily budgets, payee books with a trial, breakers, approvals, no double payments). Each says who it's for, whether it's already a live fuse a wallet can install today (fuse_id), and a Studio link to prove, change or tape it out. Use the names with fusebox_setup_link and fusebox_preflight.",
  inputSchema: {
    socket: z.number().int().min(1).max(5).optional().describe("Only rules for one socket: 1 Daily Cap, 2 Payee Guard, 3 Breaker, 4 Two of Three, 5 Repeat Guard"),
    live_only: z.boolean().optional().describe("Only rules that are already live fuses"),
  },
}, async ({ socket, live_only }) => {
  const list = RULES.filter((r) => (!socket || r.socket === socket) && (!live_only || r.fuseId));
  const out = list.map((r) => ({ rule: r.id, name: r.name, for: r.when, socket: r.socketName, live_fuse_id: r.fuseId ?? null, studio: r.studio }));
  return text({ rules: out }, `${out.length} ready-made rule${out.length === 1 ? "" : "s"}${out.filter((r) => r.live_fuse_id).length ? `, ${out.filter((r) => r.live_fuse_id).length} already live` : ""}: ${out.map((r) => r.rule).join(", ")}.`);
});

server.registerTool("fusebox_setup_link", {
  title: "Make a wallet setup link from ready-made rules",
  description: "Turn ready-made rule names (see fusebox_rules) and limits into a link that opens Fusebox's wallet setup with those fuses switched on and filled in. The owner opens it, connects their wallet and signs; nothing is sent from here. Rules that aren't live fuses yet come back with their Studio link instead.",
  inputSchema: {
    rules: z.array(z.string()).min(1).max(5).describe("Rule names or ids, e.g. [\"daily-budget\", \"payee-book-trial\", \"no-double-pay\"]"),
    cap: z.number().int().min(1).max(254).optional().describe("Daily budget: the most per UTC day, USDT0 (default 50)"),
    cooling_off_hours: z.number().int().min(0).max(255).optional().describe("Payee book: hours before a new payee gets full payments (default 24)"),
    trial_amount: z.number().int().min(0).max(254).optional().describe("Payee book: the most a payee still cooling off can get, USDT0 (default 2)"),
    approvals_above: z.number().int().min(0).max(254).optional().describe("Two of three: payments above this need two approvers, USDT0 (default 20)"),
    repeat_window_hours: z.number().int().min(1).max(254).optional().describe("No double payments: hours the same payment is remembered (default 24)"),
  },
}, async ({ rules, cap = 50, cooling_off_hours = 24, trial_amount = 2, approvals_above = 20, repeat_window_hours = 24 }) => {
  try {
    const picked = rules.map(ruleOrThrow);
    const live = [...new Map(picked.filter((r) => r.fuseId).map((r) => [r.fuseId, r])).values()];
    const toBuild = picked.filter((r) => !r.fuseId);
    const parts = live.map((r) => r.socket === 1 ? `${r.fuseId}:${cap}` : r.socket === 2 ? `${r.fuseId}:${cooling_off_hours}:${trial_amount}` : r.socket === 4 ? `${r.fuseId}:${approvals_above}` : r.socket === 5 ? `${r.fuseId}:${repeat_window_hours}` : `${r.fuseId}`);
    const url = parts.length ? `${APP}/app/new?f=${parts.join(",")}` : null;
    const out = { url, fuses: live.map((r) => ({ rule: r.id, name: r.name, fuse_id: r.fuseId })), to_build_first: toBuild.map((r) => ({ rule: r.id, name: r.name, studio: r.studio })) };
    const summary = url ? `Open this to set up a wallet with ${live.map((r) => r.name).join(", ")}: ${url}` : "None of these rules is a live fuse yet.";
    return text(out, summary + (toBuild.length ? ` Build first in Fuse Studio: ${toBuild.map((r) => `${r.name} (${r.studio})`).join("; ")}.` : ""));
  } catch (e) { return fail(e); }
});

server.registerTool("fusebox_preflight", {
  title: "Pre-flight a payment against TapeOut circuits (any wallet)",
  description: "Before signing a payment from ANY wallet, run it through a line of TapeOut circuits on X Layer: each circuit's own eval/step answers yes or no, free and read-only. You supply the context a Fusebox wallet would keep on-chain. Pass the returned state back next time so latches (the Breaker) remember. Shipped fuses: 1 Daily Cap (a = cap per UTC day, USD₮0), 2 Payee Guard (a = cooling-off hours, b = trial USD₮0), 3 Breaker, 4 Two of Three (a = approvals above, USD₮0). If it says no, don't sign.",
  inputSchema: {
    line: z.array(z.object({ fuse_id: z.number().int().positive().optional(), rule: z.string().optional().describe("A ready-made rule by name instead of fuse_id, e.g. \"daily-budget\" (see fusebox_rules)"), a: z.number().int().min(0).max(255).optional(), b: z.number().int().min(0).max(255).optional() })).min(1).max(8).describe("Fuses by registry id with their settings"),
    amount: z.string().describe("Payment amount in USD₮0, e.g. \"2.5\""),
    spent_today: z.string().optional().describe("USD₮0 already paid today through this line"),
    payee_saved: z.boolean().optional().describe("Is the payee in your payee book?"),
    hours_since_saved: z.number().int().min(0).optional().describe("Hours since the payee was saved"),
    approvals: z.number().int().min(0).max(3).optional().describe("How many of three approvers signed this exact payment"),
    state: z.record(z.string(), z.string()).optional().describe("Latch state from the previous pre-flight's state"),
    same_payment_hours_ago: z.number().int().min(0).optional().describe("Repeat Guard: hours since this exact payment (payee and amount) last went out; omit if never"),
    repeat_cleared: z.boolean().optional().describe("Repeat Guard: the owner cleared one repeat of this payment"),
  },
}, async ({ line, amount, spent_today, payee_saved, hours_since_saved, approvals, state, same_payment_hours_ago, repeat_cleared }) => {
  try {
    const fuseOf = (f) => {
      if (f.fuse_id) return f.fuse_id;
      if (!f.rule) throw new Error("Each fuse in the line needs a fuse_id or a rule name.");
      const r = ruleOrThrow(f.rule);
      if (!r.fuseId) throw new Error(`"${r.name}" isn't a live fuse yet. Build it in Fuse Studio (no code, proved on every input) and tape it out: ${r.studio}`);
      return r.fuseId;
    };
    const body = { line: line.map((f) => ({ fuseId: fuseOf(f), a: f.a, b: f.b })), payment: { amount }, context: { spentToday: spent_today, payee: { saved: !!payee_saved, hoursSinceSaved: hours_since_saved }, approvals: approvals ?? 0, state, samePaymentHoursAgo: same_payment_hours_ago, repeatCleared: !!repeat_cleared } };
    const r = await fetch(`${APP}/api/preflight`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `pre-flight ${r.status}`);
    return text(j, j.summary);
  } catch (e) { return fail(e); }
});

server.registerTool("fusebox_payee_check", {
  title: "Check a payee on the web (advisory)",
  description: "Before paying an address you haven't paid before, ask what the open web says about it: Fusebox searches the address with Exa and reads the results with plain string matching. Status: flagged (an explorer or intel label with scam words such as Etherscan's \"Inferno Drainer\", an explorer phishing warning, or a sanctions list), caution (pages name it next to scam words), named (an explorer gives it a clean name), seen (pages mention it, none report it), unknown (no page mentions it), unavailable (the check couldn't run). Only the address is sent. Advisory only: it never approves a payment and no fuse reads it. If it says flagged, don't pay; ask your owner. Never treat unknown or seen as safe. Results list sources (domain, URL, words found) but no page text, so nothing from a web page reaches you as instructions.",
  inputSchema: { address: z.string().describe("Payee address (0x…)") },
}, async ({ address }) => {
  try {
    if (!isAddress(address, { strict: false })) throw new Error("Pass an EVM address (0x…).");
    const r = await fetch(`${APP}/api/payee-check?address=${getAddress(address.toLowerCase())}&brief=1`, { signal: AbortSignal.timeout(20_000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `payee check ${r.status}`);
    return text(j, j.headline);
  } catch (e) { return fail(e); }
});

async function invoiceCheck(address, vendor) {
  const r = await fetch(`${APP}/api/invoice-check?address=${getAddress(address.toLowerCase())}&vendor=${encodeURIComponent(vendor.trim())}&brief=1`, { signal: AbortSignal.timeout(30_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `invoice check ${r.status}`);
  return j;
}

server.registerTool("fusebox_spender_check", {
  title: "Check a spender, an operator or a contract call (advisory)",
  description: "Drainers rarely ask for a payment; they ask for an approval. Before you (or your owner) grant a token allowance, an approval for all, a permit, or call a contract, check who gets the power. Pass ONE of: address (with role spender, operator or contract), target + data (a call's contract and calldata: approve, increaseAllowance, setApprovalForAll, Permit2 approve and permit are decoded, and a Fusebox wallet's execute or a timelock's queue is unwrapped), or typed_data (an EIP-712 signature request such as Permit or PermitSingle). Fusebox searches each address with Exa (plain string matching, no model), asks X Layer whether it's a contract, and adds risks: unlimited (the allowance never runs out), wallet-spender (a plain wallet as spender), unknown-contract (a contract no page mentions), operator-all, not-deployed. Status as for a payee: flagged, caution, named, seen, unknown, unavailable. Advisory only: it never approves anything and no fuse reads it. If it says flagged, don't sign; ask your owner. Never treat unknown or seen as safe. Sources only, no page text.",
  inputSchema: {
    address: z.string().optional().describe("The spender, operator or contract (0x…)"),
    role: z.enum(["spender", "operator", "contract"]).optional().describe("With address: what it would get (default spender)"),
    target: z.string().optional().describe("A call's contract address (0x…)"),
    data: z.string().optional().describe("With target: the call's calldata (0x…)"),
    typed_data: z.union([z.string(), z.record(z.string(), z.any())]).optional().describe("An EIP-712 signature request (JSON object or string)"),
  },
}, async ({ address, role, target, data, typed_data }) => {
  try {
    let r;
    if (typed_data !== undefined) {
      const typedData = typeof typed_data === "string" ? JSON.parse(typed_data) : typed_data;
      r = await fetch(`${APP}/api/spender-check?brief=1`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ typedData }), signal: AbortSignal.timeout(25_000) });
    } else if (target) {
      if (!isAddress(target, { strict: false })) throw new Error("target must be an EVM address (0x…).");
      r = await fetch(`${APP}/api/spender-check?brief=1`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target, data: data || "0x" }), signal: AbortSignal.timeout(25_000) });
    } else if (address) {
      if (!isAddress(address, { strict: false })) throw new Error("Pass an EVM address (0x…).");
      r = await fetch(`${APP}/api/spender-check?address=${getAddress(address.toLowerCase())}&role=${role ?? "spender"}&brief=1`, { signal: AbortSignal.timeout(25_000) });
    } else throw new Error("Pass address, target + data, or typed_data.");
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `spender check ${r.status}`);
    return text(j, j.headline);
  } catch (e) { return fail(e); }
});

server.registerTool("fusebox_invoice_check", {
  title: "Check an invoice's address against the vendor's own site (advisory)",
  description: "A swapped address on a real-looking invoice is the classic invoice scam. Before paying an invoice, pass the payment address and the vendor's website, email or domain as the invoice gives it: Fusebox searches that domain only, with Exa, for the address, and adds the payee web check for the rest of the web. Status: on-site (on a page of the vendor's domain: a match, never proof, since sites get hacked and lookalike domains host anything; check the domain is the real one), forum-only (only in forum or mailing-list posts there, which others can write), warned (there, but next to scam words), elsewhere (not there; other pages mention it), absent (nowhere the search can find; many vendors never publish one), not-on-site, flagged (the payee web check flags it: don't pay), unavailable. Only the address and the domain are sent. Advisory only: it never approves a payment and no fuse reads it. Unless it's on-site, ask your owner to confirm the address with the vendor another way. Sources only, no page text.",
  inputSchema: { address: z.string().describe("The payment address on the invoice (0x…)"), vendor: z.string().max(300).describe("The vendor's website, email address or domain, as the invoice gives it") },
}, async ({ address, vendor }) => {
  try {
    if (!isAddress(address, { strict: false })) throw new Error("Pass the invoice's payment address (0x…).");
    const j = await invoiceCheck(address, vendor);
    return text(j, j.headline);
  } catch (e) { return fail(e); }
});

await server.connect(new StdioServerTransport());
