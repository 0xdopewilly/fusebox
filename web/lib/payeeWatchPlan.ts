import type { WebReading, WebStatus } from "./payeeSignals";

/**
 * Saved-payee watch, the parts that don't touch the network: which payees are due for a fresh web check, whether a
 * reading earns an alert, and the Telegram message it sends. Kept apart from payeeWatch.ts so it can be tested alone.
 *
 * Only two readings alert: flagged and caution. Each one alerts once per wallet and payee, and a caution after a
 * flagged alert stays quiet (the owner already heard the worse news). Named, seen and unknown never alert: a web check
 * can't call an address safe, so it has nothing to say about a payee that nobody reports.
 */
export interface WatchState { at: number; status: WebStatus }
export type Warn = "flagged" | "caution";

/** Payees whose last watch is older than `every` (never watched first, then the oldest), at most `limit` of them. */
export function pickDue(entries: { payee: string; state: WatchState | null }[], now: number, every: number, limit = Infinity): string[] {
  return entries
    .filter((e) => !e.state || now - e.state.at >= every)
    .sort((a, b) => (a.state?.at ?? 0) - (b.state?.at ?? 0))
    .slice(0, limit)
    .map((e) => e.payee);
}

/** The alert a reading earns, given which alerts this wallet already sent for this payee. */
export function warnFor(status: WebStatus, sent: { flagged: boolean; caution: boolean }): Warn | null {
  if (status === "flagged") return sent.flagged ? null : "flagged";
  if (status === "caution") return sent.flagged || sent.caution ? null : "caution";
  return null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * The Telegram message (HTML) for a saved payee that just turned flagged or caution. Sources are named and linked,
 * one per site, strongest first; page titles and excerpts stay out (web text doesn't go into the alert).
 */
export function warningMessage(o: { app: string; wallet: string; payee: string; reading: WebReading; atlas?: boolean }): { text: string; buttons: { text: string; url: string }[][] } {
  const r = o.reading, flagged = r.status === "flagged";
  const who = o.atlas ? "Atlas (the public demo wallet)" : `wallet <code>${short(o.wallet)}</code>`;
  const sources = [...r.findings]
    .filter((f) => f.report || f.strong || f.label)
    .sort((a, b) => Number(b.strong) - Number(a.strong) || Number(b.report) - Number(a.report))
    .filter((f, i, all) => /^https?:\/\//i.test(f.url) && all.findIndex((x) => x.domain === f.domain) === i)
    .slice(0, 3);
  const lines = [
    flagged ? `⚠️ <b>A saved payee was flagged</b>` : `⚠️ <b>A saved payee is named on scam pages</b>`,
    `<code>${esc(o.payee)}</code>`,
    `saved on ${who}`,
    ``,
    esc(r.headline.replace(/^Flagged: /, "")),
  ];
  if (sources.length) {
    lines.push(``, `Sources:`);
    for (const f of sources) lines.push(`• <a href="${esc(f.url)}">${esc(f.source)}</a>${f.label ? `: “${esc(f.label)}”` : ""}`);
  }
  lines.push(
    ``,
    `<i>A saved payee is one the fuses trust. If you don't know exactly why it's ${flagged ? "flagged" : "named there"}, remove it on the wallet's Payees tab. This check only warns: nothing was paid or blocked because of it.</i>`,
  );
  return { text: lines.join("\n"), buttons: [[{ text: "Open the wallet", url: `${o.app}/app/w/${o.wallet}` }]] };
}
