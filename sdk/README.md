# fusebox-sdk

TypeScript client for [Fusebox](https://usefusebox.com) wallets on X Layer. An AI agent holds a key
that can only ask the wallet to pay, and every payment has to pass the wallet's **fuses**: small logic circuits
taped out on [TapeOut](https://tapeout.net) and evaluated on X Layer in the same transaction. One no, and nothing moves.

```bash
npm install fusebox-sdk viem
```

**New in 0.9.0**
- **Spender check:** `checkSpender(address, { role })` and `checkCall({ target, data })` / `checkCall({ typedData })`
  look at whoever an allowance, approval for all, permit or contract call would hand power to: the web reading
  (Exa), whether it's a contract on X Layer, and risks like an unlimited allowance. Advisory, sources only.
- **Invoice check:** `checkInvoice(address, vendor)` says whether an invoice's payment address appears on the
  vendor's own website (Exa, that domain only): `on-site` is a match, never proof.

**New in 0.8.0**
- **Payee web check:** `checkPayee(address)` asks what the open web says about a payee before your agent pays it
  (Exa search, read with plain string matching): `flagged`, `caution`, `named`, `seen` or `unknown`, with sources.
  Advisory: it never approves a payment and no fuse reads it. Only the address is sent.

**New in 0.6.0**
- **Ready-made rules by name:** `RULES` lists Fuse Studio's 13 ready-made rules, five of them live fuses.
  `setupLink([...names], limits)` turns names into a wallet setup link, and `preflight()` accepts `{ rule: "daily-budget" }`.
- **Repeat Guard in pre-flight:** `context.samePaymentHoursAgo` and `context.repeatCleared`.

**New in 0.5.0**
- **v2 contracts:** new wallets and the fuse market, including the Repeat Guard (fuse 5: the same invoice sent
  twice is paid once). v1 wallets such as Atlas keep working.
- **Telegram alerts:** `pay()` reports its transaction, so anyone following the wallet on Telegram gets a message.
- **x402 proofs are signed (breaking):** `fetch()` signs its payment proof with the agent key, and
  `requirePayment` / `verifyFuseboxPayment` require that signature from the agent that paid. Before this, anyone
  watching the chain could redeem a buyer's payment first. Buyers and sellers both need 0.5.0.

## Check a payment (free, no key)

```ts
import { Fusebox } from "fusebox-sdk";

const fb = new Fusebox(); // Atlas, the public demo wallet, on X Layer mainnet
const c = await fb.check("0x9f3e71b8D05A2c6E94f13B7d5E0A8C2F6B19c41A", "2.5");
console.log(c.allowed); // false
console.log(c.summary);
// Stopped: Payee Guard (not a saved payee); Breaker (a payment to a stranger trips it, and it stays blown
// until the owner resets it). Nothing would move.
```

`check` runs the wallet's own `check()` on X Layer: every fuse answers, with the reason, and nothing is sent.

## Pay as the agent

```ts
const agent = new Fusebox({ wallet: "0xYourFuseboxWallet", account: process.env.FUSEBOX_AGENT_KEY as `0x${string}` });

const r = await agent.pay("0x69dB89385E8a69278a49335C432d0c70ec86A6C4", "12.5", "Invoice INV-7790, Kano Cotton");
if (r.paid) console.log(`paid, decision #${r.decisionId}`, r.txUrl);
else console.log(r.summary); // "Not sent. Stopped: Daily Cap (…)" — ask the owner, don't retry
```

`pay` checks first and doesn't send a payment the fuses would refuse, because a refused payment is still recorded
on-chain and its checks are still paid for. Pass `{ checkFirst: false }` to record the attempt anyway. The memo
is stored with the decision; no fuse ever reads it, so a convincing story can't talk a payment through.

After each payment, `pay` tells Fusebox its transaction hash, so anyone following the wallet on Telegram
([@FuseboxAlertsBot](https://t.me/FuseboxAlertsBot)) gets a message: paid, or stopped and why. Fusebox reads the decision
back from X Layer itself; nothing else is sent.

## Gasless agents

The agent key doesn't need OKB. The wallet's owner turns gasless on once (owner console → People → *Turn gasless
on*, which makes [FuseboxRelay](https://www.oklink.com/xlayer/address/0x30c5267870bA23e6C748a7F6a4Dd353982B66D9d) one
of the wallet's agents). Then:

```ts
const r = await agent.pay(payee, "0.5", "Invoice INV-7791", { gasless: true });
// r.summary: "Paid 0.5 USDT0 to 0x69dB… (decision #17). Gasless: the agent only signed; the relayer paid the gas."
```

The agent signs the payment (EIP-712: wallet, token, payee, amount, memo, its next nonce, a deadline) and Fusebox's
relayer submits it. The wallet's fuses decide it in the same transaction, exactly as if the agent had sent it. A
signature works once, only for that payment, only before its deadline, and only while its signer is still one of the
wallet's agents: switching an agent off voids everything it signed. The relay is permissionless, so
`signPayment()` gives you the signed payment to submit from any key you like instead.

## Five sockets, nine fuses

Wallets made since Nov 20 (v2, `ADDRESSES.factory`) can install any of the nine listed fuses: the five originals (Daily
Cap, Payee Guard, Breaker, Two of Three and the **Repeat Guard**) and four rival designs for the first four sockets
(Per-Payment Cap, Strict Payee Book, Two-Strike Breaker, Lead Approver). The Repeat Guard stops the same amount to the same payee inside the owner's window, so an
invoice sent twice is paid once. `check` and `pay` explain it like any other fuse:

```
Stopped: Repeat Guard (the same amount to this payee already went out in the last 24 h; the owner can clear one
repeat). Nothing would move.
```

Older wallets, Atlas included, keep their first four originals and keep working: a wallet always reads its own registry.

## Follow the wallet

```ts
const stop = fb.watch((d) => {
  if (!d.paid) console.log(`Stopped ${d.amount} USDT0 to ${d.to}: ${d.fuses.filter((f) => f.verdict !== "pass").map((f) => f.name).join(", ")}`);
});

const s = await fb.status();   // balance, prepaid fees, each fuse (and whether it's blown), counts, daily budgets
const h = await fb.history();  // every decision, oldest first
```

## Pay for APIs (x402)

`fetch()` works like `fetch`, except that when a URL answers `402` with an x402 offer that takes Fusebox payments,
the price goes through the wallet's fuses like any payment, and only a payment they allow is made. Then the request
is retried with the proof.

```ts
const { response, payment } = await agent.fetch("https://usefusebox.com/api/x402/prices", {}, { maxPrice: "0.05" });
console.log(payment?.summary);   // "Paid 0.01 USDT0 to 0x69dB… for …/prices (decision #7)."
const prices = await response.json();

await agent.fetch(url, {}, { dryRun: true });   // the price and what the fuses would say; nothing paid
```

Selling: gate any fetch-style route behind a Fusebox payment.

```ts
import { createPublicClient, http } from "viem";
import { xLayer, x402 } from "fusebox-sdk";
const client = createPublicClient({ chain: xLayer, transport: http() });

export async function GET(req: Request) {
  const g = await x402.requirePayment(req, { payTo: "0xYou", price: "0.01", secret: process.env.X402_SECRET!, client,
    markUsed: (tx) => db.insertIfAbsent("x402:" + tx) });   // one payment buys one response
  if (!g.paid) return g.response;                          // 402 with a fresh offer, or why it didn't count
  return Response.json(await getData(), { headers: g.headers });
}
```

The `fusebox` scheme: the offer carries a nonce the seller signed; the buyer pays through its fuses with
`x402 <nonce>` in the memo and retries with `PAYMENT-SIGNATURE`: the wallet, the transaction, and the paying agent's
signature over the nonce and transaction (`x402.proofMessage`). The seller checks on X Layer that the Fusebox factory
made the wallet, that its Decision allowed this payee and price with that nonce, that USDT0 moved, and that the
signature comes from the agent that paid, so nobody watching the chain can redeem the payment first. `x402.verifyFuseboxPayment()` does that check on its own, for your own stack. x402's `exact` scheme
doesn't fit a Fusebox wallet: it's a contract that only pays through its fuses, so the on-chain Decision is the proof.

## Pre-flight, for any wallet

Not using a Fusebox wallet yet? Run a payment through any line of TapeOut circuits before your agent signs it from
its own wallet. TapeOut's processor decides each fuse on X Layer, read-only and free; you send the context a
Fusebox wallet would keep on-chain, and the latch state comes back for next time.

```ts
import { preflight } from "fusebox-sdk";
const r = await preflight({
  line: [{ fuseId: 1, a: 50 }, { fuseId: 2, a: 24, b: 2 }, { fuseId: 3 }, { fuseId: 4, a: 20 }],
  payment: { amount: "2.5" },
  context: { spentToday: "10", payee: { saved: true, hoursSinceSaved: 72 }, approvals: 0, state: lastState },
});
if (r.allowed) { lastState = r.state; /* sign it */ }
```

## Payee web check

Before paying an address for the first time, ask what the open web says about it. Fusebox searches the address
with [Exa](https://exa.ai) and reads the results with plain string matching: an explorer label with scam words
(Etherscan's "Inferno Drainer"), an explorer's phishing warning or a sanctions list is `flagged`. You get sources,
never page text.

```ts
import { checkPayee } from "fusebox-sdk";
const web = await checkPayee("0x00001f78189bE22C3498cFF1B8e02272C3220000");
if (web.status === "flagged") throw new Error(web.headline); // 'Flagged: Etherscan labels this address "Inferno Drainer". …'
```

It only warns: `unknown` (no page mentions it) is what a new address looks like, and what a new scam looks like too.

## Ready-made rules

Fuse Studio's library is in the SDK: 13 common agent policies (a daily budget, a payee book with a trial, a breaker,
two of three approvers, no double payments, and so on). Five are already live fuses (`fuseId`); the others carry a
`studio` link that opens them in Fuse Studio, to prove and tape out.

```ts
import { RULES, findRule, setupLink, preflight } from "fusebox-sdk";

findRule("daily-budget");   // { name: "Daily budget", fuseId: 1, studio: "https://…/app/studio?draft=…", … }

// a link that opens wallet setup with these fuses on and filled in; the owner connects and signs
const { url, toBuild } = setupLink(["daily-budget", "payee-book-trial", "no-double-pay"], { cap: 20, repeatWindowHours: 48 });

// check a payment against rules by name, from any wallet
await preflight({ line: [{ rule: "daily-budget", a: 50 }, { rule: "no-double-pay", a: 24 }], payment: { amount: "5" }, context: { samePaymentHoursAgo: 3 } });
```

## Approvals

When an approval fuse is what said no, `check` and `pay` say so and give the page where approvers sign. When
signatures are all that stand in the way, `pay()` also alerts the approvers' phones (the request is signed with the
agent's key and checked on X Layer; approvers turn alerts on at /app/approve):

```ts
const r = await agent.pay(payee, "40", "Q4 bulk order");
if (r.needsApproval) console.log(r.needsApproval.url, r.needsApproval.notified); // retry once two have signed

await agent.requestApproval(payee, "40", "Q4 bulk order"); // the same alert, on its own
const waiting = await fb.pending(approverAddress);        // everything waiting on this approver, across wallets
```

## Approve and freeze

```ts
const approver = new Fusebox({ wallet, account: approverKey });
await approver.approve(payee, "40");  // Two of Three: this exact payee and amount

await agent.freeze();                  // agent, approver or owner: stop everything now (only the owner can reset)
```

## API

| | |
|---|---|
| `new Fusebox({ wallet?, rpc?, account?, api?, publicClient?, walletClient? })` | `account` is a private key or any viem `Account`; without it the client is read-only |
| `check(to, amount)` | `{ allowed, fuses: [{ name, verdict, why }], summary, block }` |
| `pay(to, amount, memo, { checkFirst?, notify?, gasless? })` | `{ paid, sent, decisionId, txUrl, feePaid, fuses, summary, needsApproval? }` |
| `signPayment(to, amount, memo, { validFor? })` / `payGasless(to, amount, memo)` | a signed payment for FuseboxRelay / sign it and let Fusebox's relayer send it |
| `fetch(url, init?, { maxPrice?, dryRun?, memo? })` | `{ response, payment?: { paid, price, payTo, summary, fuses, tx, settlement } }` (x402) |
| `requestApproval(to, amount, memo?)` | alert the wallet's approvers about a payment an approval fuse holds |
| `preflight({ line, payment, context })` | any wallet: a payment through a line of TapeOut circuits, with the next latch state |
| `checkPayee(address, { api? })` | what the open web says about a payee: `{ status, headline, label?, findings }` (advisory) |
| `status()` / `fuses()` | the wallet and its line of fuses |
| `history()` | decisions from Fusebox's indexed log (X Layer RPCs cap log ranges) |
| `watch(onDecision, { pollingInterval? })` | returns a function that stops watching |
| `approve(to, amount)` / `freeze()` | approver sign-off, emergency stop |
| `pending(approver)` | payments waiting on an approver, across wallets |
| `x402.requirePayment(req, opts)` / `x402.verifyFuseboxPayment(client, payload, requirements)` | selling over x402 |
| `xLayer`, `ADDRESSES`, the contract ABIs | for your own viem calls |

Amounts are USDT0 with up to 6 decimals. Fuses from any designer work; ones that aren't Fusebox's own are named
from their on-chain metadata. For MCP clients (Claude Code, Cursor and others) there's
[`fusebox-mcp`](https://www.npmjs.com/package/fusebox-mcp); for the Vercel AI SDK, LangChain and ElizaOS,
[`fusebox-tools`](https://www.npmjs.com/package/fusebox-tools). Docs: https://usefusebox.com/docs

MIT
