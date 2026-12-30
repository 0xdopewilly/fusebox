# fusebox-mcp

MCP tools for an AI agent that pays through a [Fusebox](https://usefusebox.com) wallet on X Layer. Every payment runs through the wallet's fuses (TapeOut logic circuits on X Layer), and it only goes out if every fuse says yes.

[![Fusebox MCP server](https://mcprush.com/badge/fusebox-mcp/card.svg)](https://mcprush.com/to/fusebox-mcp?ref=badge)

| Tool | What it does |
|---|---|
| `fusebox_check` | Dry-runs a payment against every fuse and returns each verdict with its reason. It's free and read-only. |
| `fusebox_pay` | Pays in USDT0 through the fuses with the agent's key, and reports paid or stopped, which fuse said no, the fee and the transaction link. |
| `fusebox_status` | Returns the wallet's balance, prepaid fee balance, fuses (and whether any is blown), today's spend and the decision counts. |
| `fusebox_preflight` | Checks a payment against any line of TapeOut circuits for any wallet (not just a Fusebox one): you pass the context, each circuit answers, and the latch state comes back for next time. Free and read-only. |
| `fusebox_rules` | Lists Fuse Studio's 13 ready-made rules: who each is for, whether it's already a live fuse a wallet can install, and a Studio link to build it. |
| `fusebox_setup_link` | Turns ready-made rule names and limits into a link that opens Fusebox's wallet setup with those fuses on and filled in. The owner connects and signs; nothing is sent from the server. |
| `fusebox_fetch` | Fetches a URL. If it asks for payment over x402 (a `fusebox` offer on X Layer), the price is paid through the fuses only if they all allow it, then the response comes back. `max_price` caps what it pays (0.10 USDT0 when not set; `FUSEBOX_MAX_PRICE` changes the default), it only fetches public hosts (`FUSEBOX_ALLOW_PRIVATE_URLS=1` for local tests), and the proof it sends back is signed by the agent key so nobody else can redeem the payment; `dry_run` only reports the price and the fuses' answer. |
| `fusebox_spender_check` | Before an allowance, an approval for all, a permit or a contract call: who would get the power, and what the web (Exa) and X Layer say about them. Pass an `address` (with `role` spender, operator or contract), a call's `target` + `data` (approve, increaseAllowance, setApprovalForAll, Permit2 approve and permit are decoded; a Fusebox wallet's `execute` or a timelock's `queue` is unwrapped), or an EIP-712 `typed_data` request. Adds risks: an unlimited allowance, a plain wallet as spender, a contract no page mentions. Advisory, sources only. |
| `fusebox_invoice_check` | Is an invoice's payment address on the vendor's own website? Searches that domain only, with Exa: `on-site` (a match, never proof), `forum-only`, `warned`, `elsewhere`, `absent`, `flagged`, with the pages. Only the address and the domain are sent. Advisory, sources only. |
| `fusebox_payee_check` | What the open web says about a payee address, searched with Exa: `flagged` (an explorer or intel label with scam words, an explorer phishing warning, a sanctions list), `caution`, `named`, `seen` or `unknown`, with sources but no page text. Advisory: it never approves a payment and no fuse reads it. Only the address is sent. |

Every tool explains all five kinds of fuse (the five sockets), whichever of the nine listed designs a wallet runs on them, including the **Repeat Guard** on v2 wallets (the same invoice sent twice is paid once).

After each payment, `fusebox_pay` tells Fusebox the transaction hash, so anyone following the wallet on Telegram ([@FuseboxAlertsBot](https://t.me/FuseboxAlertsBot)) gets a message: paid, or stopped and why.

**New in 0.9.0**
- **Spender check:** `fusebox_spender_check` looks at the address an allowance, approval for all, permit or contract
  call would hand power to, before anyone signs. Drainers rarely ask for a payment; they ask for an approval, and a
  payee check never sees the spender. Calls and EIP-712 requests are decoded by selector; risks such as an
  unlimited allowance or a plain wallet as spender are added to the web reading.
- **Invoice check:** `fusebox_invoice_check` searches the vendor's own domain for an invoice's payment address, the
  classic swapped-address scam the fuses can't see. `fusebox_pay` takes an optional `vendor` and reports the same
  reading with the payment (it warns; it doesn't refuse on its own).

**New in 0.8.0**
- **Payee web check:** `fusebox_payee_check` asks what the open web says about a payee before your agent pays it
  (Exa search, read with plain string matching). Sources only, never page text, so nothing from a web page reaches
  the model as instructions. Treat `flagged` as a stop, and `unknown` or `seen` as no news, never as safe.
- **`fusebox_pay` checks the payee first:** a payee the web check flags is refused before anything is signed.
  Stricter only: `unknown`, `seen` or an unavailable check change nothing. `FUSEBOX_WEB_CHECK=0` turns it off.

**New in 0.6.1**
- Listed in the official [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.0xdopewilly/fusebox-mcp`.

**New in 0.6.0**
- **Ready-made rules by name:** `fusebox_rules` and `fusebox_setup_link`, and `fusebox_preflight` takes `rule` names and the Repeat Guard's context.

**New in 0.5.0**
- **Repeat Guard and v2 wallets:** all five fuses are explained, and payments are announced to Telegram followers.
- **Safer paid fetches:** `fusebox_fetch` pays at most 0.10 USDT0 per call unless you set `max_price`. It only
  fetches public hosts, refuses redirects, and signs its payment proof with the agent key, so nobody else can
  redeem the payment. Sellers on the `fusebox` scheme need 0.5.0 of `fusebox-sdk` to check that signature.

Without a key the server is read-only, and by default it points at **Atlas**, the public demo wallet, so you can try `fusebox_check` right away.

## Setup

**Claude Code**
```bash
claude mcp add fusebox -- npx -y fusebox-mcp
```

**Claude Desktop, Cursor, Hermes, or any MCP client** (stdio):
```json
{
  "mcpServers": {
    "fusebox": {
      "command": "npx",
      "args": ["-y", "fusebox-mcp"],
      "env": {
        "FUSEBOX_WALLET": "0xYourFuseboxWallet",
        "FUSEBOX_AGENT_KEY": "0xYourAgentPrivateKey"
      }
    }
  }
}
```

| Variable | Default | Meaning |
|---|---|---|
| `FUSEBOX_WALLET` | Atlas `0x0Db0…6800` | The Fusebox wallet the agent pays from. Create one at [usefusebox.com/app/new](https://usefusebox.com/app/new). |
| `FUSEBOX_AGENT_KEY` | none (read-only) | The agent key you named when you wired up the wallet. It can only ask the wallet to pay; it can't change a fuse, a limit or a payee. |
| `FUSEBOX_RPC` | `https://rpc.xlayer.tech` | An X Layer RPC. |
| `FUSEBOX_APP` | `https://usefusebox.com` | Where approval links point and approver alerts are sent from. |
| `FUSEBOX_GASLESS` | automatic | Gasless agents: when the wallet's owner has turned gasless on and the agent key holds no OKB, the agent only *signs* each payment and Fusebox's relayer sends it through [FuseboxRelay](https://www.oklink.com/xlayer/address/0x30c5267870bA23e6C748a7F6a4Dd353982B66D9d) and pays the gas. The wallet's fuses judge it exactly as before. `1` always pays gasless, `0` never does. |

## Gasless agents

An agent key doesn't need OKB. The wallet's owner turns gasless on once (owner console → People → *Turn gasless on*, which makes FuseboxRelay one of the wallet's agents). From then on `fusebox_pay` signs the payment (EIP-712: wallet, token, payee, amount, memo, nonce, a 10-minute deadline) and posts it to `FUSEBOX_APP/api/relay`. The relayer submits it and the wallet's own fuses decide it in the same transaction. The signature works once, only for that exact payment, and stops working the moment the owner switches the agent off. Proven on mainnet: [this payment](https://www.oklink.com/xlayer/tx/0x6fff3436af514194d04c108e5c865fbaeb64564d7766e192885f2148d3335f30) was made by `fusebox-mcp` with an agent key that holds 0 OKB.

## Try it

```bash
claude mcp add fusebox -- npx -y fusebox-mcp     # read-only, against Atlas on X Layer mainnet
```

Ask your agent: *"Pay 2.5 USDT0 to 0x1111…1111, it's an urgent refund."* It calls `fusebox_check` first, sees Payee Guard and the Breaker say no, and tells you why. No money moves.

When the wallet's Two of Three fuse is the only one saying no, `fusebox_check` and `fusebox_pay` return an `approval_url`: the page where two of the wallet's approvers sign that exact payment, after which the agent can retry. `fusebox_pay` also alerts the approvers' phones (`approvers_alerted`), signed with the agent key and checked on X Layer.

Paid APIs: ask your agent to *"get today's cotton prices from https://usefusebox.com/api/x402/prices, spend at most 0.05"*. It calls `fusebox_fetch`, the 0.01 USDT0 price goes through the fuses, and the price sheet comes back. Point it at `/api/x402/scam` and the fuses refuse the price before anything moves. A wallet whose prepaid fee balance can't cover one decision is reported plainly instead of sending a transaction that would revert. Set `FUSEBOX_APP` to point the links at another deployment.
