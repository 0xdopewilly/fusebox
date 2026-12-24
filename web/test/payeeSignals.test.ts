// node --test test/payeeSignals.test.ts  (Node 23.6+ runs TypeScript directly)
// Fixtures are real Exa search results (Dec 23 2026), trimmed to url, title and highlights.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readWeb, clean, type RawResult } from "../lib/payeeSignals.ts";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/exa/${name}.json`, import.meta.url), "utf8")) as { address: string; results: RawResult[] };
const read = (name: string) => { const f = fx(name); return readWeb(f.address, f.results); };

test("a drainer Etherscan labels is flagged, with its label", () => {
  const r = read("inferno-drainer");
  assert.equal(r.status, "flagged");
  assert.deepEqual(r.label, { name: "Inferno Drainer", source: "Etherscan", bad: true });
  assert.match(r.headline, /Etherscan labels this address "Inferno Drainer"/);
  assert.ok(r.findings[0].strong);
});

test("hack exploiters are flagged by explorer or intel labels", () => {
  const ronin = read("ronin-exploiter");
  assert.equal(ronin.status, "flagged");
  assert.match(ronin.label!.name, /Ronin Bridge Exploiter/);
  assert.ok(ronin.findings.some((f) => f.kind === "sanctions" && f.strong), "OpenSanctions entry counts");
  const bybit = read("bybit-exploiter");
  assert.equal(bybit.status, "flagged");
  assert.equal(bybit.label!.name, "Bybit Exploiter 1");
});

test("well-known clean addresses are named, never flagged", () => {
  const uni = read("uniswap-router");
  assert.equal(uni.status, "named");
  assert.equal(uni.label!.name, "Uniswap: Universal Router v2");
  assert.equal(uni.reports, 0, "a clone explorer's 'Flagged address' text isn't a report");
  const v = read("vitalik");
  assert.equal(v.status, "named");
  assert.equal(v.label!.source, "Etherscan");
  assert.equal(v.label!.name, "vitalik.eth");
  const usdt = read("usdt");
  assert.equal(usdt.status, "named");
  assert.equal(usdt.label!.bad, false);
  assert.ok(usdt.reports >= 1, "help pages about fake-USDT scams cite the real contract");
  assert.match(usdt.headline, /also appears on \d+ pages? about scams/);
});

test("Fusebox's own pages never raise a flag about our own wallets", () => {
  const r = read("atlas");
  assert.equal(r.status, "seen");
  assert.equal(r.reports, 0);
  assert.ok(r.pages >= 4);
});

test("pages that don't contain the address don't count", () => {
  const r = read("unused");
  assert.equal(r.status, "unknown");
  assert.equal(r.pages, 0);
  assert.equal(r.findings.length, 0);
});

test("a checker's question title isn't a report; a page title that names the address next to scam words is", () => {
  const a = "0x1111111111111111111111111111111111111111";
  const q = readWeb(a, [{ url: "https://checker.example/a", title: `Is ${a} malicious? Sanctions and scam check`, highlights: [`Is ${a} malicious? whether sanctions lists, ransomware payment records, scam lists`] }]);
  assert.equal(q.status, "seen");
  const rep = readWeb(a, [{ url: "https://forum.example/t/1", title: "I got scammed by a fake OTC desk", highlights: [`they asked me to send USDT to ${a}`] }]);
  assert.equal(rep.status, "caution");
  assert.deepEqual(rep.findings[0].words, ["scammed"]);
  const body = readWeb(a, [{ url: "https://news.example/x", title: "Weekly market wrap", highlights: [`whales moved funds from ${a}; elsewhere a phishing site drained users`] }]);
  assert.equal(body.status, "seen", "scam words only in body text don't raise a flag");
});

test("explorer warnings and scam databases", () => {
  const a = "0x2222222222222222222222222222222222222222";
  const w = readWeb(a, [{ url: `https://etherscan.io/address/${a}`, title: `Address: ${a} | Etherscan`, highlights: ["Warning! There are reports that this address was used in a Phishing scam. Please exercise caution."] }]);
  assert.equal(w.status, "flagged");
  assert.match(w.headline, /warns this address was reported for a scam/);
  const ca = readWeb(a, [{ url: `https://www.chainabuse.com/address/${a}`, title: "Chainabuse report", highlights: [`Reported address ${a}`] }]);
  assert.equal(ca.status, "caution");
  assert.equal(ca.findings[0].source, "Chainabuse");
  const fp = readWeb(a, [{ url: `https://etherscan.io/address/${a}`, title: `Fake_Phishing184520 | Address: 0x2222...2222 | Etherscan`, highlights: [a] }]);
  assert.equal(fp.status, "flagged");
  assert.equal(fp.label!.name, "Fake_Phishing184520");
});

test("web text is made safe to show and can't fake a source", () => {
  const a = "0x3333333333333333333333333333333333333333";
  const r = readWeb(a, [
    { url: "javascript:alert(1)", title: "x", highlights: [a] },
    { url: "https://etherscan.io.evil.example/address/" + a, title: "Totally Safe Wallet | Address: x | Etherscan", highlights: [a] },
  ]);
  assert.equal(r.pages, 1, "a javascript: link is dropped");
  assert.equal(r.findings[0].kind, "page", "a lookalike host isn't Etherscan");
  assert.equal(r.label, undefined);
  assert.equal(clean("a\u202eb\u0000c  ## d"), "a b c d");
});
