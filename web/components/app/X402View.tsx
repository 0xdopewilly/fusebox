"use client";
import { useState } from "react";
import type { Address } from "viem";
import type { PaymentRequired } from "@/lib/x402core";
import type { CheckResult } from "@/lib/atlas";
import { short, OKLINK } from "@/lib/hooks";
import { PageChrome } from "./m/chrome";
import { useLang } from "@/lib/i18n";
import { whyZh } from "@/lib/whyZh";
import { errZh } from "@/lib/errZh";
import Receipt from "@/components/kit/Receipt";
import CodeTabs from "@/components/kit/CodeTabs";
import "@/app/app/v2-build.css";

export interface Offer { path: string; name: string; seller: string; price: string; payTo: Address; blurb: string; honest: boolean; url: string; offer: PaymentRequired | null }

const STEPS: [string, string][] = [
  ["GET /api/x402/prices", "The seller answers 402 with an offer in the PAYMENT-REQUIRED header: price, payee, and a nonce it signed."],
  ["check() on X Layer", "Before anything moves, the price goes through the wallet's TapeOut circuits like any payment. A no stops here, for free."],
  ["pay() through the fuses", "Every fuse decides in the same transaction; the memo carries the nonce, which ties the payment to this one offer."],
  ["Retry with the proof", "PAYMENT-SIGNATURE carries the transaction, signed by the agent that paid. The seller checks it on X Layer, serves the response and sends a receipt."],
];
const STEPS_ZH: [string, string][] = [
  ["GET /api/x402/prices", "卖家返回 402，并在 PAYMENT-REQUIRED 头里附上报价：价格、收款方，以及它签名的 nonce。"],
  ["在 X Layer 上 check()", "资金移动之前，价格会像任何付款一样经过钱包的 TapeOut 电路。被拒绝就停在这里，不花一分钱。"],
  ["pay() 经过保险丝", "每个保险丝都在同一笔交易里做出决策；备注带着 nonce，把这笔付款和这一份报价绑定在一起。"],
  ["带上证明重试", "PAYMENT-SIGNATURE 携带这笔交易，由付款的智能体签名。卖家在 X Layer 上核验后返回响应，并发送收据。"],
];
/** The demo sellers (lib/x402 DEMO_APIS) in Chinese, by path; a seller not listed here shows as it came. */
const OFFER_ZH: Record<string, { name: string; seller?: string; blurb: string }> = {
  "/api/x402/prices": { name: "实时棉花价格表", blurb: "Atlas 的真实供应商按次出售今日价格。已保存的收款方，每次一美分：所有保险丝都应放行。" },
  "/api/x402/scam": { name: "“批发棉花，三折，仅限今天”", seller: "一个没人保存过的地址", blurb: "智能体货比三家时可能碰到的好得离谱的报价。陌生收款方、高价：保险丝应在资金移动前拒绝它。" },
};
/** Tab labels for the code samples; the code itself stays as written. */
const CODE_TAB_ZH: Record<string, string> = { agent: "智能体 · fusebox-sdk", mcp: "智能体 · fusebox-mcp", seller: "卖家 · 任意 fetch 风格路由", facilitator: "卖家 · 你自己的 x402 栈" };
/** The check API's error lines, in Chinese. */
const API_ZH: Record<string, string> = {
  "Checks run against the demo wallets only.": "只能对演示钱包运行检查。",
  "Enter a valid 0x address for the payee.": "请输入有效的 0x 收款方地址。",
  "Enter an amount above 0, up to 6 decimals.": "请输入大于 0 的金额，最多 6 位小数。",
  "Couldn't reach X Layer just now. Try again.": "暂时连不上 X Layer，请重试。",
  "Couldn't reach X Layer.": "连不上 X Layer。",
  "Couldn't reach the server. Try again.": "连不上服务器，请重试。",
};

const CODE: Record<string, [string, string]> = {
  agent: ["Agent · fusebox-sdk", `import { Fusebox } from "fusebox-sdk";

const fb = new Fusebox({ wallet: "0xYourFuseboxWallet", account: process.env.AGENT_KEY });

// pays only if the price clears maxPrice and every fuse on the wallet
const { response, payment } = await fb.fetch("https://usefusebox.com/api/x402/prices", {}, { maxPrice: "0.05" });
console.log(payment?.summary);   // Paid 0.01 USD₮0 to 0x69dB… for …/prices (decision #7).
const prices = await response.json();`],
  mcp: ["Agent · fusebox-mcp", `// Claude Desktop, Cursor, any MCP client
{ "mcpServers": { "fusebox": {
  "command": "npx", "args": ["-y", "fusebox-mcp"],
  "env": { "FUSEBOX_WALLET": "0xYourFuseboxWallet", "FUSEBOX_AGENT_KEY": "0x…" }
} } }

// then the agent calls
fusebox_fetch({ url: "https://usefusebox.com/api/x402/prices", max_price: "0.05" })`],
  seller: ["Seller · any fetch-style route", `import { createPublicClient, http } from "viem";
import { xLayer, x402 } from "fusebox-sdk";

const client = createPublicClient({ chain: xLayer, transport: http() });

export async function GET(req: Request) {
  const g = await x402.requirePayment(req, {
    payTo: "0xYou", price: "0.01", secret: process.env.X402_SECRET!, client,
    markUsed: (tx) => db.insertIfAbsent("x402:" + tx),   // one payment buys one response
  });
  if (!g.paid) return g.response;                // 402 with a fresh offer, or why it didn't count
  return Response.json(await getData(), { headers: g.headers });
}`],
  facilitator: ["Seller · your own x402 stack", `# Fusebox's hosted facilitator for the "fusebox" scheme (x402's verify / settle shape)
curl https://usefusebox.com/api/x402/facilitator/supported

curl -X POST https://usefusebox.com/api/x402/facilitator/settle \\
  -H 'content-type: application/json' \\
  -d '{ "paymentPayload": { … }, "paymentRequirements": { … } }'
# → { "success": true, "transaction": "0x…", "payer": "0x…" }   (once per payment)`],
};

function SellerCard({ o }: { o: Offer }) {
  const { t: tr, zh } = useLang();
  const oz = zh ? OFFER_ZH[o.path] : undefined;
  const [res, setRes] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [raw, setRaw] = useState(false);
  const req = o.offer?.accepts.find((a) => a.scheme === "fusebox");
  const nonce = String(req?.extra?.nonce ?? "");
  const run = async () => {
    setBusy(true); setErr(null);
    try { const r = await fetch(`/api/check?to=${o.payTo}&amount=${o.price}`); const j = await r.json(); if (!r.ok) setErr(j.error ?? "Couldn't reach X Layer."); else setRes(j); }
    catch { setErr("Couldn't reach the server. Try again."); } finally { setBusy(false); }
  };
  return (
    <article className={`x4-card${o.honest ? "" : " scam"}`} data-a>
      <div className="x4-card-h"><span className={`x4-who ${o.honest ? "ok" : "no"}`}>{o.honest ? tr("Honest seller", "诚实卖家") : tr("Scam seller", "诈骗卖家")}</span><a href={o.path} target="_blank" rel="noreferrer"><code>GET {o.path}</code> ↗</a></div>
      <h3>{oz?.name ?? o.name}</h3>
      <p className="x4-blurb">{oz?.blurb ?? o.blurb}</p>
      <dl className="x4-kv">
        <div><dt>{tr("Price", "价格")}</dt><dd>{o.price} USD₮0</dd></div>
        <div><dt>{tr("Pay to", "收款方")}</dt><dd><a href={`${OKLINK}/address/${o.payTo}`} target="_blank" rel="noreferrer">{short(o.payTo)} ↗</a><small>{oz?.seller ?? o.seller}</small></dd></div>
        <div><dt>{tr("Scheme", "方案")}</dt><dd>{req ? tr(`${req.scheme} on ${req.network}`, `${req.network} 上的 ${req.scheme}`) : tr("none", "无")}</dd></div>
        <div><dt>Nonce</dt><dd title={nonce}>{nonce ? `${nonce.slice(0, 22)}…` : tr("none", "无")}<small>{nonce ? tr(`good until ${new Date(Number(nonce.split(".")[0]) * 1000).toISOString().slice(11, 16)} UTC`, `有效期至 ${new Date(Number(nonce.split(".")[0]) * 1000).toISOString().slice(11, 16)} UTC`) : ""}</small></dd></div>
      </dl>
      <div className="x4-actions">
        <button className="btn lime" onClick={() => { setRes(null); run(); }} disabled={busy}>{busy ? tr("Asking X Layer…", "正在询问 X Layer…") : <>{tr("Would Atlas pay this?", "Atlas 会付这笔吗？")} <span className="k">→</span></>}</button>
        <button className="btn ghost" aria-expanded={raw} onClick={() => setRaw((v) => !v)}>{zh ? (raw ? "隐藏 402 报价" : "查看 402 报价") : <>{raw ? "Hide" : "Show"} the 402 offer</>}</button>
      </div>
      {raw && <pre className="x4-raw" tabIndex={0}>{JSON.stringify(o.offer, null, 2)}</pre>}
      {err && <div className="err m">{zh ? API_ZH[err] ?? errZh(err) : err}</div>}
      {res && (
        <Receipt key={res.block + String(res.allowed)} tear={tr("Tear it off", "撕下")} onTorn={() => setRes(null)}>
          <div className="rcp-top"><b>{tr("Atlas, check()", "Atlas，check()")}</b><span>{tr(`X Layer block ${res.block.toLocaleString("en-US")}`, `X Layer 区块 ${res.block.toLocaleString("en-US")}`)}</span></div>
          <div className="rcp-line"><span>{oz?.name ?? o.name}</span></div>
          <div className="rcp-line"><span>{tr("Pay to", "收款方")}</span><span>{short(o.payTo)}</span></div>
          <div className="rcp-line"><span>{tr("Price", "价格")}</span><span>{o.price} USD₮0</span></div>
          <hr />
          {res.fuses.map((f) => (
            <div key={f.name} className="rcp-fuse">
              <div className="rcp-line"><span>{f.name}</span><b className={f.status === "pass" ? "ok" : "no"}>{f.status === "pass" ? tr("Passed", "通过") : tr("Stopped", "拦截")}</b></div>
              <p>{zh ? whyZh(f.why) : f.why}</p>
            </div>
          ))}
          <hr />
          <div className={`rcp-total ${res.allowed ? "ok" : "no"}`}><span>{res.allowed ? tr("Would pay", "会付款") : tr("Refused", "已拒绝")}</span><b>{res.allowed ? `${o.price} USD₮0` : "0 USD₮0"}</b></div>
          <p className="rcp-say">{res.allowed
            ? tr("Every fuse holds. Atlas would pay and get the response.", "所有保险丝放行。Atlas 会付款并拿到响应。")
            : tr(`Refused before a cent moved: ${res.fuses.filter((f) => f.status !== "pass").map((f) => f.name).join(" and ")}.`, `资金移动前已拒绝：${res.fuses.filter((f) => f.status !== "pass").map((f) => f.name).join("、")}。`)}</p>
          <div className="rcp-bar" aria-hidden="true">{Array.from((nonce || o.payTo).replace(/[^0-9a-f]/gi, "").slice(0, 40)).map((ch, i) => <i key={i} style={{ width: 1 + (parseInt(ch, 16) % 3), marginRight: 1 + (parseInt(ch, 16) >> 2) % 3 }} />)}</div>
          <p className="rcp-end">{tr("Read-only. Nothing was paid.", "只读检查。没有付任何钱。")}</p>
        </Receipt>
      )}
    </article>
  );
}

export default function X402View({ offers, origin }: { offers: Offer[]; origin: string }) {
  const { t: tr, zh } = useLang();
  const steps = zh ? STEPS_ZH : STEPS;
  const tabLabel = (k: string) => (zh ? CODE_TAB_ZH[k] ?? CODE[k][0] : CODE[k][0]);
  const TX = "https://www.oklink.com/xlayer/tx/0x058bd5ebfdee9be441a2d556f31bc5511c16e5a02b3ed60d7ba81dcc54d31f94";
  return (
    <div className="page bd-page bd-x402">
      <PageChrome title={tr("Pay per call", "按次付费")} sub={tr("x402 through the fuses", "x402 经过保险丝")} info={<><p>{tr(
        <>Agents pay for APIs with x402: the server answers 402 with a price, the agent pays and asks again. With Fusebox the price goes through the wallet&apos;s fuses first, so a scam price list is stopped like a scam invoice, before anything moves.</>,
        <>智能体用 x402 为 API 付费：服务器返回 402 和价格，智能体付款后再请求一次。用了 Fusebox，价格会先经过钱包的保险丝，所以诈骗价目表会像诈骗发票一样，在资金移动前就被拦下。</>,
      )}</p>{steps.map(([h, p], i) => <p key={i}><b>{h}{tr(".", "。")}</b> {p}</p>)}</>} />
      <section className="try-head m-hide">
        <h1 className="disp" data-a>{tr(<>Pay <span className="hl">per call</span>.</>, <><span className="hl">按次</span>付费。</>)}</h1>
        <div className="bd-side" data-a><p>{tr(
          <>Agents pay for APIs with x402: the server answers <span className="lime">402</span> with a price, the agent pays and asks again. With Fusebox the price goes through the wallet&apos;s fuses first (logic circuits taped out on TapeOut), so a scam price list is stopped like a scam invoice, before anything moves.</>,
          <>智能体用 x402 为 API 付费：服务器返回 <span className="m lime">402</span> 和价格，智能体付款后再请求一次。用了 Fusebox，价格会先经过钱包的保险丝（在 TapeOut 上流片的逻辑电路），所以诈骗价目表会像诈骗发票一样，在资金移动前就被拦下。</>,
        )}</p></div>
      </section>

      <h2 className="sr">{tr("How a paid call works", "一次付费调用是怎么进行的")}</h2>
      <ol className="x4-flow m-hide" data-a>
        {steps.map(([h, p], i) => <li key={i} style={{ "--i": i } as React.CSSProperties}><i aria-hidden="true" /><code>{h}</code><p>{p}</p></li>)}
      </ol>

      <h2 className="x4-h" data-a>{tr("Two live sellers", "两个在线卖家")}<small>{tr("Real offers, signed just now. Ask X Layer whether Atlas would pay each one.", "真实报价，刚刚签名。问问 X Layer，Atlas 会不会为每一个付款。")}</small></h2>
      <div className="x4-cards">{offers.map((o) => <SellerCard key={o.path} o={o} />)}</div>
      <p className="proof" data-a>{tr(
        <>The check is Atlas&apos;s real, read-only <span className="lime">check()</span> on X Layer. An agent using <span className="lime">fb.fetch()</span> or the MCP&apos;s <span className="lime">fusebox_fetch</span> runs the same check, then pays only what it allows. Atlas bought the price sheet for real on mainnet: <a className="lime" href={TX} target="_blank" rel="noreferrer">0.01 USD₮0 through four TapeOut fuses, decision #6 ↗</a></>,
        <>这里的检查是 Atlas 在 X Layer 上真实、只读的 <span className="lime">check()</span>。使用 <span className="lime">fb.fetch()</span> 或 MCP 的 <span className="lime">fusebox_fetch</span> 的智能体会运行同样的检查，然后只付它允许的部分。Atlas 已在主网上真实买过这份价格表：<a className="lime" href={TX} target="_blank" rel="noreferrer">0.01 USD₮0 经过四个 TapeOut 保险丝，决策 #6 ↗</a></>,
      )}</p>

      <section className="x4-code" data-a>
        <h2 className="x4-h">{tr("Use it", "接入")}<small>{tr("For agents and for sellers.", "给智能体，也给卖家。")}</small></h2>
        <CodeTabs label={tr("Code samples", "代码示例")} copy={tr("Copy", "复制")} copied={tr("Copied", "已复制")}
          tabs={(Object.keys(CODE) as (keyof typeof CODE)[]).map((k) => ({ key: k, label: tabLabel(k).replace(/ · /, zh ? "：" : ": "), code: CODE[k][1].replaceAll("https://usefusebox.com", origin.includes("localhost") ? origin : "https://usefusebox.com") }))} />
      </section>

      <section className="x4-why m-hide" data-a>
        <div><h3>{tr("Why a scheme of its own", "为什么要单独的方案")}</h3><p>{tr(
          <>x402&apos;s <span className="m">exact</span> scheme has the payer sign a USD₮0 transfer off-chain. A Fusebox wallet is a contract that only pays through its fuses, so it can&apos;t sign one, and shouldn&apos;t: that signature would skip the fuses. In the <span className="m">fusebox</span> scheme the on-chain Decision is the proof.</>,
          <>x402 的 <span className="m">exact</span> 方案要求付款方在链下签一笔 USD₮0 转账。Fusebox 钱包是只能经由保险丝付款的合约，所以它签不了，也不该签：那个签名会绕过保险丝。在 <span className="m">fusebox</span> 方案里，链上的 Decision 就是证明。</>,
        )}</p></div>
        <div><h3>{tr("What the seller checks", "卖家检查什么")}</h3><p>{tr(
          <>The factory made the paying wallet (<span className="m">isWallet</span>), its Decision allowed this payee and price, USD₮0 really moved, the memo carries this offer&apos;s nonce, and the transaction hasn&apos;t bought anything before.</>,
          <>付款钱包由工厂合约创建（<span className="m">isWallet</span>），它的 Decision 允许了这个收款方和价格，USD₮0 确实转出，备注里带着这份报价的 nonce，而且这笔交易之前没有买过任何东西。</>,
        )}</p></div>
        <div><h3>{tr(<>What the agent can&apos;t do</>, <>智能体做不到什么</>)}</h3><p>{tr(
          <>Pay a seller its owner never saved, pay over the daily cap, or pay a big price without two approvers, however the API words its offer. The fuses don&apos;t read the offer. They read the payee, the amount and the wallet.</>,
          <>付给所有者从未保存过的卖家、超过每日限额付款、没有两位审批人就付一笔高价，无论 API 的报价怎么措辞都不行。保险丝不读报价，只看收款方、金额和钱包。</>,
        )}</p></div>
      </section>
    </div>
  );
}
