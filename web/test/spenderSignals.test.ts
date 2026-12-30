// node --test test/spenderSignals.test.ts  The spender wording over real Exa readings (fixtures from Dec 23 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readWeb, type RawResult } from "../lib/payeeSignals.ts";
import { readSpender } from "../lib/spenderSignals.ts";

const web = (name: string) => { const f = JSON.parse(readFileSync(new URL(`./fixtures/exa/${name}.json`, import.meta.url), "utf8")) as { address: string; results: RawResult[] }; return readWeb(f.address, f.results); };
const SAFE = /\bsafe\b|trusted|verified|legit/i;

test("a flagged spender says don't approve, keeps the reason, and adds the chain's risks", () => {
  const r = readSpender(web("inferno-drainer"), { role: "spender", contract: false, unlimited: true });
  assert.equal(r.status, "flagged");
  assert.match(r.headline, /Inferno Drainer/);
  assert.match(r.lead, /Don't approve it to spend your tokens/);
  assert.deepEqual(r.risks, ["unlimited", "wallet-spender"]);
  assert.ok(r.headline.startsWith(r.lead), "the headline is the lead plus the risks");
});

test("a named contract is named, never called safe", () => {
  const r = readSpender(web("uniswap-router"), { role: "spender", contract: true });
  assert.equal(r.status, "named");
  assert.match(r.lead, /calls this contract "Uniswap/);
  assert.match(r.lead, /A name isn't a guarantee/);
  assert.doesNotMatch(r.headline, SAFE);
  assert.deepEqual(r.risks, []);
});

test("a contract no page mentions is a risk of its own; a fresh wallet as spender is too", () => {
  const fresh = readSpender(web("unused"), { role: "spender", contract: true });
  assert.equal(fresh.status, "unknown");
  assert.deepEqual(fresh.risks, ["unknown-contract"]);
  assert.match(fresh.headline, /fresh contract for each campaign/);
  const eoa = readSpender(web("unused"), { role: "spender", contract: false });
  assert.deepEqual(eoa.risks, ["wallet-spender"]);
  for (const r of [fresh, eoa]) assert.doesNotMatch(r.headline, SAFE);
});

test("an operator always carries the approval-for-all risk; a call to empty code is called out", () => {
  assert.ok(readSpender(web("uniswap-router"), { role: "operator", contract: true }).risks.includes("operator-all"));
  assert.deepEqual(readSpender(web("unused"), { role: "contract", contract: false }).risks, ["not-deployed"]);
});

test("without the web check, the chain's facts still show; a revoke needs nothing", () => {
  const r = readSpender(null, { role: "spender", contract: false, unlimited: true });
  assert.equal(r.status, "unavailable");
  assert.deepEqual(r.risks, ["unlimited", "wallet-spender"]);
  assert.match(r.lead, /only what the chain says/);
  const quiet = readSpender(null, { role: "spender", contract: true });
  assert.match(quiet.headline, /Nothing changes/);
  const revoke = readSpender(web("inferno-drainer"), { role: "spender", contract: false, revoke: true });
  assert.deepEqual(revoke.risks, []);
  assert.match(revoke.headline, /Revoking needs no web check/);
});

test("one page or many: the verbs agree", () => {
  const seen = readSpender({ ...web("vitalik"), status: "seen", pages: 1 }, { role: "spender", contract: false });
  assert.match(seen.lead, /^1 page mentions this wallet/);
});
