// fusebox_spender_check + fusebox_invoice_check over a real MCP client, and the SDK's checkSpender / checkCall /
// checkInvoice, against an app (APP, default the live site). Real Exa searches: a few cents per full run, cached 12 h.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { encodeFunctionData, maxUint256, parseAbi } from "viem";
import { checkCall, checkInvoice, checkSpender } from "../../sdk/dist/index.js";
const APP = process.env.APP || "https://usefusebox.com";
let fails = 0; const check = (n, ok, d = "") => { if (!ok) fails++; console.log((ok ? "PASS" : "FAIL") + "  " + n + (d ? "  · " + d : "")); };
const DRAINER = "0x00001f78189bE22C3498cFF1B8e02272C3220000", UNI = "0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af";
const USDT0 = "0x779Ded0c9e1022225f8E0630b35a9b54bE713736", ATLAS = "0x0Db0457715a6445D8a65F820d717a6B39Be66800";
const TOR_ETH = "0x532Fb5D00f40ced99B16d1E295C77Cda2Eb1BB4F"; // the Tor Project's donation address, published in its own repo's commits
const NOWHERE = "0x1E91dB86a9E468A4D98b24034B2c74e68705379D"; // Fusebox's deployer: never on torproject.org
const abi = parseAbi(["function approve(address,uint256)", "function execute(address,uint256,bytes)"]);
const approveDrainer = encodeFunctionData({ abi, functionName: "approve", args: [DRAINER, maxUint256] });
const SAFE = /\bsafe\b|trusted|legit/i;

// SDK: spender
const d = await checkSpender(DRAINER, { api: APP });
check("sdk: a drainer as spender is flagged", d.status === "flagged" && /Inferno Drainer/.test(d.headline), d.lead);
check("sdk: spender check carries no page titles or text", (d.web.findings ?? []).every((f) => !("title" in f) && !("excerpt" in f)));
const u = await checkSpender(UNI, { api: APP });
check("sdk: Uniswap's router is named, a contract, never called safe", u.status === "named" && u.contract === true && !SAFE.test(u.headline), u.lead);
const c = await checkCall({ target: USDT0, data: approveDrainer }, { api: APP });
check("sdk: an unlimited approve to a drainer: decoded, flagged, unlimited", c.call.kind === "allowance" && c.status === "flagged" && c.checks[0].risks.includes("unlimited"), c.call.en);
const wrapped = await checkCall({ target: ATLAS, data: encodeFunctionData({ abi, functionName: "execute", args: [USDT0, 0n, approveDrainer] }) }, { api: APP });
check("sdk: the same approve inside a Fusebox wallet's execute is unwrapped", wrapped.call.via === "execute" && wrapped.checks[0]?.address === DRAINER);
const permit = await checkCall({ typedData: { primaryType: "Permit", domain: { verifyingContract: USDT0 }, message: { owner: ATLAS, spender: DRAINER, value: maxUint256.toString(), nonce: 0, deadline: 9e9 } } }, { api: APP });
check("sdk: an EIP-712 permit to a drainer is flagged before anyone signs it", permit.call.kind === "permit" && permit.status === "flagged");
const revoke = await checkCall({ target: USDT0, data: encodeFunctionData({ abi, functionName: "approve", args: [DRAINER, 0n] }) }, { api: APP });
check("sdk: a revoke needs no check", revoke.status === "nothing-to-check" && revoke.checks.length === 0);
check("sdk: a non-address is a clear error", /EVM address/.test(String(await checkSpender("hello", { api: APP }).catch((e) => e.message))));

// SDK: invoice
const on = await checkInvoice(TOR_ETH, "https://www.torproject.org/donate", { api: APP });
check("sdk: Tor's address is found on torproject.org (in its mailing-list posts), with sources", on.domain === "torproject.org" && ["on-site", "forum-only"].includes(on.status) && on.pages.length > 0, on.status);
check("sdk: invoice pages carry URLs, no page text", on.pages.every((p) => p.url && !("excerpt" in p) && !("title" in p)));
check("sdk: a match is never called safe", !SAFE.test(on.headline));
const off = await checkInvoice(NOWHERE, "billing@torproject.org", { api: APP });
check("sdk: an address Tor never published isn't on its site", ["elsewhere", "absent", "not-on-site"].includes(off.status) && off.pages.length === 0, off.status);
const bad = await checkInvoice(DRAINER, "torproject.org", { api: APP });
check("sdk: a drainer on an invoice is flagged whatever the site says", bad.status === "flagged");
check("sdk: a vendor that isn't a domain is a clear error", /website|domain/.test(String(await checkInvoice(TOR_ETH, "localhost", { api: APP }).catch((e) => e.message))));

// MCP
const m = new Client({ name: "spender-test", version: "0.0.0" });
await m.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../index.mjs", import.meta.url))], env: { PATH: process.env.PATH, FUSEBOX_APP: APP } }));
const tools = (await m.listTools()).tools.map((t) => t.name);
check("mcp: fusebox_spender_check and fusebox_invoice_check are listed", tools.includes("fusebox_spender_check") && tools.includes("fusebox_invoice_check"));
const s1 = await m.callTool({ name: "fusebox_spender_check", arguments: { target: USDT0, data: approveDrainer } });
check("mcp: the drainer approve comes back flagged", s1.structuredContent?.status === "flagged", s1.content[0].text.split("\n")[0].slice(0, 120));
const s2 = await m.callTool({ name: "fusebox_spender_check", arguments: { address: UNI, role: "contract" } });
check("mcp: an address in the contract role", s2.structuredContent?.role === "contract" && s2.structuredContent?.status === "named");
const s3 = await m.callTool({ name: "fusebox_spender_check", arguments: { typed_data: JSON.stringify({ primaryType: "PermitSingle", message: { details: { token: USDT0, amount: maxUint256.toString() }, spender: DRAINER } }) } });
check("mcp: a Permit2 signature request as a string", s3.structuredContent?.status === "flagged");
const s4 = await m.callTool({ name: "fusebox_spender_check", arguments: {} });
check("mcp: no input is a clear error", s4.isError === true);
const i1 = await m.callTool({ name: "fusebox_invoice_check", arguments: { address: TOR_ETH, vendor: "torproject.org" } });
check("mcp: invoice check finds Tor's address on its domain", ["on-site", "forum-only"].includes(i1.structuredContent?.status), i1.content[0].text.split("\n")[0].slice(0, 120));
check("mcp: sources only, no web text", !/tor-commits\] \[donate/.test(i1.content[0].text));
await m.close();
console.log("\n" + (fails ? fails + " FAILED" : "ALL PASSED"));
process.exit(fails ? 1 : 0);
