// node --test test/payeeWatch.test.ts : the saved-payee watch's choices (who's due, what alerts, what it says)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readWeb, type RawResult } from "../lib/payeeSignals.ts";
import { pickDue, warnFor, warningMessage } from "../lib/payeeWatchPlan.ts";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/exa/${name}.json`, import.meta.url), "utf8")) as { address: string; results: RawResult[] };
const read = (name: string) => { const f = fx(name); return { address: f.address, reading: readWeb(f.address, f.results) }; };
const DAY = 24 * 3600_000, now = 10 * DAY;

test("never-watched payees go first, then the oldest; fresh ones wait", () => {
  const due = pickDue([
    { payee: "a", state: { at: now - 2 * DAY, status: "seen" } },
    { payee: "b", state: null },
    { payee: "c", state: { at: now - 3 * DAY, status: "unknown" } },
    { payee: "d", state: { at: now - 3600_000, status: "seen" } },
  ], now, DAY);
  assert.deepEqual(due, ["b", "c", "a"]);
  assert.deepEqual(pickDue([{ payee: "x", state: null }, { payee: "y", state: null }], now, DAY, 1), ["x"]);
});

test("only flagged and caution alert, once each, and caution stays quiet after flagged", () => {
  const none = { flagged: false, caution: false };
  assert.equal(warnFor("flagged", none), "flagged");
  assert.equal(warnFor("caution", none), "caution");
  for (const s of ["named", "seen", "unknown"] as const) assert.equal(warnFor(s, none), null);
  assert.equal(warnFor("flagged", { flagged: true, caution: false }), null);
  assert.equal(warnFor("flagged", { flagged: false, caution: true }), "flagged", "caution then flagged: the worse news still goes out");
  assert.equal(warnFor("caution", { flagged: true, caution: false }), null);
  assert.equal(warnFor("caution", { flagged: false, caution: true }), null);
});

test("a flagged payee's alert names the payee, the wallet and its sources, and no page text", () => {
  const { address, reading } = read("ronin-exploiter");
  assert.equal(reading.status, "flagged");
  const m = warningMessage({ app: "https://usefusebox.com", wallet: "0x6292ea57a1d50c74a5e918cfdc4dc1dbf87a577c", payee: address, reading });
  assert.match(m.text, /A saved payee was flagged/);
  assert.ok(m.text.includes(address));
  assert.match(m.text, /0x6292…577c/);
  assert.doesNotMatch(m.text, /Flagged: /);
  const links = [...m.text.matchAll(/<a href="([^"]+)">/g)].map((x) => x[1]);
  assert.ok(links.length >= 1 && links.length <= 3);
  assert.ok(links.every((u) => /^https?:\/\//.test(u)));
  for (const f of reading.findings) if (f.excerpt) assert.ok(!m.text.includes(f.excerpt), "no excerpts in the alert");
  assert.deepEqual(m.buttons, [[{ text: "Open the wallet", url: "https://usefusebox.com/app/w/0x6292ea57a1d50c74a5e918cfdc4dc1dbf87a577c" }]]);
});

test("web text can't break the message's markup or sneak in a link", () => {
  const { address, reading } = read("ronin-exploiter");
  const evil = { ...reading, headline: `x <b>bold</b> & "q"`, findings: [
    { ...reading.findings[0], url: "javascript:alert(1)", domain: "evil.example", source: "Evil", strong: true, report: true },
    { ...reading.findings[0], url: 'https://ok.example/"><a href="https://bad', domain: "ok.example", source: "<i>x</i>", strong: true, report: true },
  ] };
  const m = warningMessage({ app: "https://usefusebox.com", wallet: address, payee: address, reading: evil });
  assert.ok(!m.text.includes("javascript:"));
  assert.ok(!m.text.includes("<b>bold</b>"));
  assert.ok(m.text.includes("&lt;i&gt;x&lt;/i&gt;"));
  assert.equal([...m.text.matchAll(/<a /g)].length, 1);
});
