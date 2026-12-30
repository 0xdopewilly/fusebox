// node --test test/invoiceSignals.test.ts  Is the invoice's address on the vendor's own site?
// Fixtures: real Exa searches of torproject.org (Dec 30 2026), trimmed to url, title, highlights and date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readWeb, type RawResult } from "../lib/payeeSignals.ts";
import { domainInMemo, readInvoice, readSite, vendorDomain } from "../lib/invoiceSignals.ts";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/exa/${name}.json`, import.meta.url), "utf8")) as { address: string; domain?: string; results: RawResult[] };
const web = (name: string) => { const f = fx(name); return readWeb(f.address, f.results); };
const SAFE = /\bsafe\b|trusted|verified|legit/i;
const ADDR = "0x532Fb5D00f40ced99B16d1E295C77Cda2Eb1BB4F";

test("the vendor's domain comes from a website, an email address or a bare domain", () => {
  assert.equal(vendorDomain("https://www.TorProject.org/donate/?x=1"), "torproject.org");
  assert.equal(vendorDomain("billing@kanocotton.com"), "kanocotton.com");
  assert.equal(vendorDomain("shop.kanocotton.co.uk"), "shop.kanocotton.co.uk");
  assert.equal(vendorDomain("xn--80ak6aa92e.com"), "xn--80ak6aa92e.com", "punycode is a domain like any other");
  for (const bad of ["", "localhost", "kanocotton", "192.168.1.1", "http://[::1]/", "javascript:alert(1)", "a..b.com", "x.1"]) assert.equal(vendorDomain(bad), null, bad);
});

test("a memo's website or email is found; file names and invoice numbers aren't", () => {
  assert.equal(domainInMemo("Invoice INV-7798, kanocotton.com"), "kanocotton.com");
  assert.equal(domainInMemo("from billing@kanocotton.com, due Friday"), "kanocotton.com");
  assert.equal(domainInMemo("see https://pay.kanocotton.com/i/7798"), "pay.kanocotton.com");
  assert.equal(domainInMemo("Invoice INV-7798 (invoice.pdf)"), null);
  assert.equal(domainInMemo("Invoice INV-7798, Kano Cotton"), null);
});

test("only pages on the vendor's domain that contain the address count", () => {
  const f = fx("invoice-tor-site");
  const site = readSite(f.address, "torproject.org", f.results);
  assert.ok(site.pages.length >= 5, `found ${site.pages.length}`);
  assert.ok(site.pages.every((p) => p.host === "torproject.org" || p.host.endsWith(".torproject.org")));
  assert.ok(!site.pages.some((p) => /exit-addresses|fallback_dirs/.test(p.url)), "pages without the address are dropped");
  assert.ok(site.pages.every((p) => p.forum), "Tor's matches are all mailing-list posts");
  assert.equal(readSite(f.address, "kanocotton.com", f.results).pages.length, 0, "another domain's pages never count");
});

test("found only in mailing-list posts says so, with the explorer's name, and never says safe", () => {
  const f = fx("invoice-tor-site");
  const r = readInvoice("torproject.org", readSite(f.address, "torproject.org", f.results), null);
  assert.equal(r.status, "forum-only");
  assert.match(r.headline, /only in forum or mailing-list posts/);
  assert.doesNotMatch(r.headline, SAFE);
  const named = readInvoice("torproject.org", readSite(f.address, "torproject.org", f.results), { ...web("uniswap-router"), findings: [] });
  assert.match(named.headline, /calls this address "Uniswap/);
});

test("on the vendor's own page: a match, not proof", () => {
  const results: RawResult[] = [{ url: "https://kanocotton.com/pay", title: "Pay Kano Cotton", highlights: [`Pay invoices in USD₮0 on X Layer to ${ADDR}. We never change this address by email.`] }];
  const r = readInvoice("kanocotton.com", readSite(ADDR, "kanocotton.com", results), null);
  assert.equal(r.status, "on-site");
  assert.match(r.headline, /appears on kanocotton\.com \(1 page\)/);
  assert.match(r.headline, /isn't proof: sites get hacked/);
  assert.equal(r.pages[0].url, "https://kanocotton.com/pay");
  assert.doesNotMatch(r.headline, SAFE);
});

test("on the vendor's site next to scam words is a warning, not a match", () => {
  const results: RawResult[] = [{ url: "https://kanocotton.com/notice", title: "Notice", highlights: [`Scam alert: fake invoices ask you to pay ${ADDR.toLowerCase()}. That is not our address.`] }];
  const r = readInvoice("kanocotton.com", readSite(ADDR, "kanocotton.com", results), null);
  assert.equal(r.status, "warned");
  assert.match(r.headline, /next to words like "scam"/);
});

test("not on the site: elsewhere, nowhere, or the wider check couldn't run", () => {
  const f = fx("invoice-tor-absent");
  const site = readSite(f.address, "torproject.org", f.results);
  assert.equal(site.pages.length, 0);
  const elsewhere = readInvoice("torproject.org", site, web("vitalik"));
  assert.equal(elsewhere.status, "elsewhere");
  assert.ok(elsewhere.elsewhere.length > 0);
  assert.match(elsewhere.headline, /Confirm it with the vendor another way/);
  assert.equal(readInvoice("torproject.org", site, web("unused")).status, "absent");
  assert.equal(readInvoice("torproject.org", site, null).status, "not-on-site");
});

test("a flagged address is flagged whatever the site says; no site search is 'unavailable'", () => {
  const f = fx("invoice-tor-site");
  const r = readInvoice("torproject.org", readSite(f.address, "torproject.org", f.results), web("inferno-drainer"));
  assert.equal(r.status, "flagged");
  assert.match(r.headline, /Inferno Drainer/);
  assert.match(r.headline, /compromised/);
  assert.equal(readInvoice("torproject.org", null, null).status, "unavailable");
});

test("a match on a shared host is called out", () => {
  const results: RawResult[] = [{ url: "https://github.com/someone/pay", title: "pay", highlights: [`address ${ADDR}`] }];
  const r = readInvoice("github.com", readSite(ADDR, "github.com", results), null);
  assert.equal(r.shared, true);
  assert.match(r.headline, /Anyone can publish on github\.com/);
});
