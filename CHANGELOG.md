# Changelog

Releases of the npm packages in this repo: [`fusebox-sdk`](sdk/), [`fusebox-mcp`](mcp/) and [`fusebox-tools`](tools/).
Dates are when the version reached npm (UTC). The app at [usefusebox.com](https://usefusebox.com) and the contracts
ship continuously from `main`; their history is in the commit log.

## 0.9.0 (app live Dec 30, 2026; npm release pending)

`fusebox-sdk` 0.9.0, `fusebox-mcp` 0.9.0, and the app at usefusebox.com

- **Spender check, powered by Exa** ([#5](https://github.com/0xdopewilly/fusebox/issues/5)). Drainers rarely ask
  for a payment; they ask for an approval, and the payee check never sees the spender. `/api/spender-check` decodes
  a call by its selector (approve, increaseAllowance, setApprovalForAll, Permit2 approve, permit; a Fusebox wallet's
  `execute` and a timelock's `queue` are unwrapped) or an EIP-712 request (Permit, PermitSingle, PermitBatch,
  PermitTransferFrom), then checks each address that gets power: the payee check's Exa reading, X Layer's answer to
  "is it a contract", and risks (`unlimited`, `wallet-spender`, `unknown-contract`, `operator-all`, `not-deployed`).
  - App: the approve page has "Signing something else?" (paste a spender, a call or a signature request); a queued
    owner-timelock call that grants an allowance is named as one and its spender checked while it can still be
    cancelled; payee checks now say when a payee is a contract (approve page, approval inbox, assistant).
  - Assistant: asked to approve a spender or call a contract, it says it can't sign those, shows the reading, and
    refuses a flagged one server-side.
  - SDK `checkSpender`, `checkCall`; MCP `fusebox_spender_check`.
- **Invoice check, powered by Exa** ([#3](https://github.com/0xdopewilly/fusebox/issues/3)). `/api/invoice-check`
  searches the vendor's own domain (from a website, an email address or a bare domain) for an invoice's payment
  address and says `on-site`, `forum-only`, `warned`, `elsewhere`, `absent` or `flagged`, with the pages. A match is
  never called proof: sites get hacked, and lookalike domains host anything.
  - App: an "Invoice from" field on the approve page, an automatic check in the approval inbox when a request's memo
    names a website or email, and a reading on the assistant's payment card when the message names one.
  - SDK `checkInvoice`; MCP `fusebox_invoice_check`, and `fusebox_pay` takes an optional `vendor`.
- Same rules as the payee check for both: they warn and never approve, only public identifiers go to Exa (the
  address, and for invoices the domain), plain rules read the results (no model reads page text), agents get
  sources only, results are cached 12 hours inside the same `EXA_DAILY_CAP`, and the fuses still decide every
  payment.

## 0.8.0 (Dec 24, 2026)

`fusebox-sdk` 0.8.0, `fusebox-mcp` 0.8.0

- **Payee web check, powered by Exa.** `checkPayee(address)` in the SDK and `fusebox_payee_check` in the MCP server
  ask what the open web says about a payee before an agent pays it: `flagged`, `caution`, `named`, `seen` or
  `unknown`, with sources. Only the address is sent, plain string matching reads the results (no model reads page
  text), and agents get sources only, never page text. Advisory: no fuse reads it.
- **`fusebox_pay` checks the payee first.** A flagged payee is refused before anything is signed. Stricter only:
  `unknown`, `seen` or an unavailable check change nothing. `FUSEBOX_WEB_CHECK=0` turns it off.
- **New home.** Both packages default to `https://usefusebox.com`. The old address keeps serving `/api`, so earlier
  versions keep working.

## 0.7.0 (Dec 7, 2026)

`fusebox-sdk` 0.7.0, `fusebox-mcp` 0.7.0

- **Gasless agents.** The agent key signs an EIP-712 payment and the Fusebox relayer submits it, so the agent never
  needs OKB. The fuses still judge every payment. SDK: `{ gasless: true }`, `signPayment`, `payGasless`. MCP:
  `fusebox_pay` goes gasless when the owner turned it on and the agent key holds no OKB (`FUSEBOX_GASLESS=1` forces
  it, `0` turns it off). Proven on mainnet with a 0-OKB agent key.

## 0.6.2 (Dec 6, 2026)

`fusebox-sdk` 0.6.1, `fusebox-mcp` 0.6.2

- Package READMEs describe all nine fuses on five sockets. No code changes.

## 0.6.1 (Nov 22, 2026)

`fusebox-mcp` 0.6.1

- Listed in the official [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.0xdopewilly/fusebox-mcp`.

## 0.6.0 (Nov 21, 2026)

`fusebox-sdk` 0.6.0, `fusebox-mcp` 0.6.0

- **Ready-made rules by name.** `RULES` lists Fuse Studio's 13 ready-made rules, five of them live fuses.
  `setupLink([...names], limits)` turns names into a wallet setup link, and `preflight()` accepts `{ rule: "daily-budget" }`.
  MCP: `fusebox_rules` and `fusebox_setup_link`, and `fusebox_preflight` takes rule names.
- **Repeat Guard in pre-flight:** `context.samePaymentHoursAgo` and `context.repeatCleared`.

## 0.5.0 (Nov 21, 2026)

`fusebox-sdk` 0.5.0, `fusebox-mcp` 0.5.0

- **v2 contracts:** new wallets and the fuse market, including the Repeat Guard (the same invoice sent twice is paid
  once). v1 wallets keep working.
- **Telegram alerts:** `pay()` reports its transaction, so anyone following the wallet on Telegram gets a message.
- **x402 proofs are signed (breaking):** `fetch()` signs its payment proof with the agent key, and `requirePayment` /
  `verifyFuseboxPayment` require that signature from the agent that paid, so nobody watching the chain can redeem a
  buyer's payment first. Buyers and sellers both need 0.5.0.
- **Safer paid fetches in the MCP:** `fusebox_fetch` pays at most 0.10 USDT0 per call unless `max_price` is set,
  fetches public hosts only and refuses redirects.

## 0.4.0 (Nov 16, 2026)

`fusebox-sdk` 0.4.0, `fusebox-mcp` 0.4.0

- **Pre-flight for any wallet:** run a payment through any line of listed TapeOut circuits with your own context
  (today's spend, payee, approvals, latch state) and get the next latch state back. `preflight()` in the SDK,
  `fusebox_preflight` in the MCP.

## 0.3.0 (Nov 16, 2026)

`fusebox-sdk` 0.3.0, `fusebox-mcp` 0.3.0, `fusebox-tools` 0.1.0

- **x402 pay-per-call** on the `fusebox` scheme (eip155:196): offers, signed nonces, on-chain verification and
  `requirePayment` for sellers; `fb.fetch()` and `fusebox_fetch` for buyers. First real purchase on mainnet.
- **`fusebox-tools`:** Fusebox as tools for agent frameworks.

## 0.2.0 (Nov 16, 2026)

`fusebox-sdk` 0.2.0, `fusebox-mcp` 0.2.0

- Approval links when only Two of Three said no, and pending approvals per approver.

## 0.1.0 (Nov 15 to 16, 2026)

`fusebox-mcp` 0.1.0 (Nov 15), `fusebox-sdk` 0.1.0 (Nov 16)

- First releases. `fusebox-mcp`: check, pay and status tools for AI agents. `fusebox-sdk`: a typed viem client
  with check, pay (checked first by default), status, history, watch and approve.
