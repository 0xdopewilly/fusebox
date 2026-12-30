import "server-only";
import { getAddress, isAddress, type Address } from "viem";
import { client } from "./chain";
import { brief, checkPayee, type PayeeCheck } from "./payeeCheck";
import { readCall, readTypedData, toCheck, type CallIntent, type Role, type Subject } from "./callIntent";
import { readSpender, type SpenderReading } from "./spenderSignals";

/**
 * Spender check: before anyone signs an approval, an approval-for-all, a permit or a contract call, ask the open web
 * about the address that would get the power (Exa, through the payee check: same search, same 12-hour cache, same
 * daily cap, same "unavailable" fallback) and ask X Layer whether it's a contract. Only the address is sent to Exa.
 *
 * It warns, it never approves, and no fuse reads it.
 */
export interface SpenderCheck extends SpenderReading {
  address: Address;
  role: Role;
  /** code at the address on X Layer; null when the chain couldn't be read */
  contract: boolean | null;
  token?: Address;
  amount?: string;
  unlimited?: boolean;
  /** the payee web check's full reading (findings, label…) or its "unavailable" answer */
  web: PayeeCheck;
  by: "Exa";
}

const code = new Map<string, { at: number; v: boolean }>();
/** Is there a contract at the address on X Layer? Cached an hour; null if the chain can't be read. */
export async function isContract(a: Address): Promise<boolean | null> {
  const k = a.toLowerCase(), hit = code.get(k);
  if (hit && Date.now() - hit.at < 3600_000) return hit.v;
  try {
    const c = await client.getCode({ address: a });
    const v = !!c && c !== "0x";
    code.set(k, { at: Date.now(), v }); if (code.size > 5000) code.clear();
    return v;
  } catch { return null; }
}

/** Check one address in one role ("spender" by default). */
export async function checkSpender(addressIn: string, role: Role = "spender", extra: Pick<Subject, "token" | "amount" | "unlimited" | "revoke"> = {}): Promise<SpenderCheck> {
  if (!isAddress(addressIn, { strict: false })) throw new Error("not an address");
  const address = getAddress(addressIn.toLowerCase());
  const [web, contract] = await Promise.all([
    extra.revoke ? Promise.resolve(null) : checkPayee(address).catch(() => null),
    isContract(address),
  ]);
  const w: PayeeCheck = web ?? { address, available: false, status: "unavailable", reason: "error", by: "Exa", checkedAt: Date.now(), headline: "The web check isn't available right now." };
  const r = readSpender(w.available ? w : null, { role, contract, unlimited: extra.unlimited, revoke: extra.revoke });
  return { address, role, contract, ...(extra.token ? { token: extra.token } : {}), ...(extra.amount ? { amount: extra.amount } : {}), ...(extra.unlimited ? { unlimited: true } : {}), ...r, web: w, by: "Exa" };
}

export interface CallCheck { call: CallIntent; checks: SpenderCheck[]; status: SpenderCheck["status"] | "nothing-to-check"; headline: string }
const ORDER = ["flagged", "caution", "unavailable", "unknown", "seen", "named"] as const;

/** Decode a call (or an EIP-712 signature request) and check every address it would hand power to. */
export async function checkCall(input: { target?: string; data?: string; typedData?: unknown }): Promise<CallCheck> {
  const call = input.typedData !== undefined ? readTypedData(input.typedData) : readCall(String(input.target ?? ""), input.data);
  const subjects = toCheck(call).slice(0, 4);
  const checks = await Promise.all(subjects.map((s) => checkSpender(s.address, s.role, s)));
  if (!checks.length) return { call, checks, status: "nothing-to-check", headline: call.subjects.some((s) => s.revoke) ? "This only takes a permission away. Revoking needs no web check." : `${call.en}. Nothing in it hands power to another address.` };
  const worst = [...checks].sort((a, b) => ORDER.indexOf(a.status as never) - ORDER.indexOf(b.status as never))[0];
  return { call, checks, status: worst.status, headline: `${call.en}. ${worst.headline}` };
}

/** For agents: no page titles or excerpts, which are web text a model shouldn't take as instructions. */
export function briefSpender(c: SpenderCheck) { return { ...c, web: brief(c.web) }; }
export function briefCall(c: CallCheck) { return { ...c, checks: c.checks.map(briefSpender) }; }
