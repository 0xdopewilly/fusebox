import "server-only";
import { decodeEventLog, getAddress, type Hex } from "viem";
import { fuseboxWalletAbi } from "./abi";
import { client, DEPLOYMENT } from "./chain";
import { fuseboxLogs, TOPIC } from "./logs";
import { checkPayee, payeeCheckReady } from "./payeeCheck";
import { pickDue, warnFor, warningMessage, type WatchState } from "./payeeWatchPlan";
import { getJson, putJson, putOnce, remove } from "./store";
import { APP, chatsFor, followedWallets, say, TG_READY } from "./telegram";

/**
 * Saved-payee watch: a payee is checked on the web when it's saved, but it can be reported later. Every saved payee
 * of every wallet someone follows on Telegram is checked again about once a day (Exa, the same check as
 * payeeCheck.ts), and the moment one reads flagged or caution, the chats following that wallet get one alert with the
 * sources. Run hourly by a GitHub workflow (/api/telegram/payees); a chat turns it off with /payeealerts.
 *
 * Fresh searches have their own daily cap (PAYEE_WATCH_DAILY, default 60) inside the payee check's overall cap, so
 * the watch never uses up the checks people make in the app. Readings from the last 12 hours are reused for free.
 */
const EVERY = 24 * 3600_000;
const DAILY = Math.max(0, Number(process.env.PAYEE_WATCH_DAILY ?? 60) || 0);
const lc = (a: string) => a.toLowerCase();

/** Each wallet's saved payees right now, from its PayeeAdded and PayeeRemoved events (lower case). */
export async function payeeBook(head: number): Promise<Map<string, Set<string>>> {
  const logs = (await fuseboxLogs(head))
    .filter((l) => l.topics[0] === TOPIC.payeeAdded || l.topics[0] === TOPIC.payeeRemoved)
    .sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
  const book = new Map<string, Set<string>>();
  for (const l of logs) {
    let ev;
    try { ev = decodeEventLog({ abi: fuseboxWalletAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }); } catch { continue; }
    const w = lc(l.address), set = book.get(w) ?? new Set<string>();
    if (ev.eventName === "PayeeAdded") set.add(lc(ev.args.payee));
    else if (ev.eventName === "PayeeRemoved") set.delete(lc(ev.args.payee));
    book.set(w, set);
  }
  return book;
}

// tg/nopayee/<chat>.json: chats that turned saved-payee alerts off with /payeealerts
export async function togglePayeeAlerts(chat: number): Promise<boolean> {
  if (await getJson(`tg/nopayee/${chat}.json`)) { await remove(`tg/nopayee/${chat}.json`); return true; }
  await putJson(`tg/nopayee/${chat}.json`, { at: Date.now() });
  return false;
}
const muted = async (chat: number) => !!(await getJson(`tg/nopayee/${chat}.json`));

/** Tell the chats following `wallet` that its saved `payee` now reads flagged or caution, once per reading. */
async function warn(wallet: string, payee: string, reading: Awaited<ReturnType<typeof checkPayee>>): Promise<number> {
  if (!reading.available) return 0;
  const base = `tg/payeewarn/${wallet}/${payee}`;
  const kind = warnFor(reading.status, { flagged: !!(await getJson(`${base}/flagged.json`)), caution: !!(await getJson(`${base}/caution.json`)) });
  if (!kind) return 0;
  const chats = [];
  for (const c of await chatsFor(getAddress(wallet))) if (!(await muted(c))) chats.push(c);
  if (!chats.length) return 0; // nobody to tell yet: say it when someone is
  if (!(await putOnce(`${base}/${kind}.json`, { at: Date.now(), headline: reading.headline }))) return 0;
  const m = warningMessage({ app: APP, wallet: getAddress(wallet), payee: getAddress(payee), reading, atlas: wallet === lc(DEPLOYMENT.atlas) });
  const out = await Promise.all(chats.map((c) => say(c, m.text, m.buttons)));
  return out.filter(Boolean).length;
}

/** One run. With `dry`, the checks run but nothing is sent or marked: it lists what would alert (for a first look). */
export async function watchPayees(deadline: number, dry = false) {
  if (!TG_READY) return { ready: false, why: "telegram" };
  if (!payeeCheckReady()) return { ready: false, why: "exa" };
  const head = Number(await client.getBlockNumber());
  const [book, followed] = await Promise.all([payeeBook(head), followedWallets()]);
  const walletsOf = new Map<string, string[]>(); // payee -> followed wallets that saved it
  for (const w of followed.map(lc)) for (const p of book.get(w) ?? []) walletsOf.set(p, [...(walletsOf.get(p) ?? []), w]);
  const payees = [...walletsOf.keys()];
  const states = await Promise.all(payees.map((p) => getJson<WatchState>(`exa/watch/${p}.json`).catch(() => null)));
  const due = pickDue(payees.map((payee, i) => ({ payee, state: states[i] })), Date.now(), EVERY);

  const day = new Date().toISOString().slice(0, 10), budgetKey = `exa/watchbudget/${day}.json`;
  let used = (await getJson<{ n: number }>(budgetKey).catch(() => null))?.n ?? 0;
  let checked = 0, flagged = 0, alerts = 0, stopped: string | null = null;
  const would: { payee: string; status: string; wallets: string[] }[] = [];
  for (const p of due) {
    if (Date.now() > deadline) { stopped = "time"; break; }
    if (used >= DAILY) { stopped = "daily cap"; break; }
    const c = await checkPayee(p);
    if (!c.available) { if (c.reason === "error") continue; stopped = c.reason; break; }
    // an old reading handed back because no new search could run (budget or Exa down): not a check, try later
    if (c.cached && Date.now() - c.checkedAt >= 12 * 3600_000) { stopped = "no fresh search"; break; }
    if (!c.cached) { used++; await putJson(budgetKey, { n: used }).catch(() => {}); }
    checked++;
    if (c.status === "flagged" || c.status === "caution") { flagged++; would.push({ payee: p, status: c.status, wallets: walletsOf.get(p)! }); }
    if (dry) continue;
    await putJson(`exa/watch/${p}.json`, { at: c.checkedAt, status: c.status } satisfies WatchState); // due again a day after the search itself
    for (const w of walletsOf.get(p)!) alerts += await warn(w, p, c);
  }
  return { ready: true, wallets: followed.length, payees: payees.length, due: due.length, checked, warnings: flagged, alerts, searchesToday: used, cap: DAILY, ...(stopped ? { stopped } : {}), ...(dry ? { dry: true, would } : {}) };
}
