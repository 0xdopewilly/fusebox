import { decodeAbiParameters, getAddress, isAddress, type Address, type Hex } from "viem";

/**
 * What a contract call or a signature would hand over, read from its bytes: who gets an allowance, who becomes an
 * operator, which contract gets called. Drainers rarely ask for a payment; they ask for an approval, and the payee
 * check never sees the spender. This finds it, so the web check can run on the right address.
 *
 * Pure and dependency-light (viem only), so the server, the browser and the tests share it. It decodes by selector,
 * not by trusting any ABI the caller sends, and unwraps a Fusebox wallet's `execute` and a timelock's `queue`.
 */
export type Role = "spender" | "operator" | "contract" | "recipient";
export interface Subject {
  role: Role;
  address: Address;
  /** the token or collection the allowance is on */
  token?: Address;
  /** raw amount as a decimal string (allowances and transfers) */
  amount?: string;
  /** an allowance so big it never runs out */
  unlimited?: boolean;
  /** the call takes an allowance away (amount 0, approval for all off) */
  revoke?: boolean;
}
export type IntentKind = "allowance" | "operator" | "permit" | "transfer" | "call" | "none";
export interface CallIntent {
  kind: IntentKind;
  /** the function, e.g. "approve" */
  fn?: string;
  /** the contract the call goes to (after unwrapping execute / queue) */
  target?: Address;
  subjects: Subject[];
  /** one line in plain English */
  en: string;
  /** set when the call was wrapped in a Fusebox wallet's execute, or a timelock's queue */
  via?: "execute" | "queue";
}

const SEL = {
  approve: "0x095ea7b3", // approve(address,uint256)
  increaseAllowance: "0x39509351", // increaseAllowance(address,uint256)
  setApprovalForAll: "0xa22cb465", // setApprovalForAll(address,bool)
  permit2Approve: "0x87517c45", // Permit2 approve(address token,address spender,uint160,uint48)
  permit: "0xd505accf", // ERC-2612 permit(address,address,uint256,uint256,uint8,bytes32,bytes32)
  transfer: "0xa9059cbb", // transfer(address,uint256)
  transferFrom: "0x23b872dd", // transferFrom(address,address,uint256)
  execute: "0xb61d27f6", // FuseboxWallet.execute(address,uint256,bytes)
  queue: "0x7e91f637", // FuseboxTimelock.queue(address,uint256,bytes)
} as const;

/** The canonical Permit2 contract, the same address on every chain. */
export const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address;
/** At or above 2^96 base units an allowance is "never runs out" for any real token (79 billion with 18 decimals). */
const HUGE = 2n ** 96n;
const sh = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const A = (a: unknown) => getAddress(String(a).toLowerCase());

function decode(types: string[], data: Hex) {
  return decodeAbiParameters(types.map((type) => ({ type })), `0x${data.slice(10)}` as Hex);
}

/** Read one call: `target` is the contract it goes to, `data` its calldata. */
export function readCall(targetIn: string, dataIn: string | null | undefined, depth = 0): CallIntent {
  if (!isAddress(targetIn, { strict: false })) throw new Error("target must be an EVM address");
  const target = A(targetIn);
  const data = (dataIn || "0x").toLowerCase() as Hex;
  if (!/^0x([0-9a-f]{2})*$/.test(data)) throw new Error("data must be 0x-prefixed hex");
  if (data.length < 10) return { kind: "none", target, subjects: [], en: data === "0x" ? `A plain transfer of the native coin to ${sh(target)}, no contract function called` : `A call to ${sh(target)} with too little data to name a function` };
  const sel = data.slice(0, 10);
  try {
    if ((sel === SEL.execute || sel === SEL.queue) && depth < 2) {
      const [inner, , innerData] = decode(["address", "uint256", "bytes"], data) as [Address, bigint, Hex];
      return { ...readCall(inner, innerData, depth + 1), via: sel === SEL.execute ? "execute" : "queue" };
    }
    if (sel === SEL.approve || sel === SEL.increaseAllowance) {
      const [spender, amount] = decode(["address", "uint256"], data) as [Address, bigint];
      const unlimited = amount >= HUGE, revoke = sel === SEL.approve && amount === 0n;
      const fn = sel === SEL.approve ? "approve" : "increaseAllowance";
      return {
        kind: "allowance", fn, target,
        subjects: [{ role: "spender", address: A(spender), token: target, amount: amount.toString(), ...(unlimited ? { unlimited } : {}), ...(revoke ? { revoke } : {}) }],
        en: revoke ? `Take away ${sh(spender)}'s allowance on token ${sh(target)}` : `Let ${sh(spender)} spend ${unlimited ? "an unlimited amount" : "up to " + amount.toString() + " base units"} of token ${sh(target)}`,
      };
    }
    if (sel === SEL.setApprovalForAll) {
      const [operator, on] = decode(["address", "bool"], data) as [Address, boolean];
      return {
        kind: "operator", fn: "setApprovalForAll", target,
        subjects: [{ role: "operator", address: A(operator), token: target, ...(on ? {} : { revoke: true }) }],
        en: on ? `Let ${sh(operator)} move every item in collection ${sh(target)}` : `Take away ${sh(operator)}'s control of collection ${sh(target)}`,
      };
    }
    if (sel === SEL.permit2Approve) {
      const [token, spender, amount] = decode(["address", "address", "uint160", "uint48"], data) as [Address, Address, bigint, number];
      const unlimited = amount >= HUGE, revoke = amount === 0n;
      return {
        kind: "allowance", fn: "Permit2.approve", target,
        subjects: [{ role: "spender", address: A(spender), token: A(token), amount: amount.toString(), ...(unlimited ? { unlimited } : {}), ...(revoke ? { revoke } : {}) }],
        en: `Through Permit2, let ${sh(spender)} spend ${unlimited ? "an unlimited amount" : amount.toString() + " base units"} of token ${sh(token)}`,
      };
    }
    if (sel === SEL.permit) {
      const [owner, spender, amount] = decode(["address", "address", "uint256", "uint256", "uint8", "bytes32", "bytes32"], data) as [Address, Address, bigint];
      const unlimited = amount >= HUGE;
      return {
        kind: "permit", fn: "permit", target,
        subjects: [{ role: "spender", address: A(spender), token: target, amount: amount.toString(), ...(unlimited ? { unlimited } : {}), ...(amount === 0n ? { revoke: true } : {}) }],
        en: `Submit ${sh(owner)}'s signed permit letting ${sh(spender)} spend ${unlimited ? "an unlimited amount" : amount.toString() + " base units"} of token ${sh(target)}`,
      };
    }
    if (sel === SEL.transfer) {
      const [to, amount] = decode(["address", "uint256"], data) as [Address, bigint];
      return { kind: "transfer", fn: "transfer", target, subjects: [{ role: "recipient", address: A(to), token: target, amount: amount.toString() }], en: `Send ${amount.toString()} base units of token ${sh(target)} to ${sh(to)}` };
    }
    if (sel === SEL.transferFrom) {
      const [from, to, amount] = decode(["address", "address", "uint256"], data) as [Address, Address, bigint];
      return { kind: "transfer", fn: "transferFrom", target, subjects: [{ role: "recipient", address: A(to), token: target, amount: amount.toString() }], en: `Move ${amount.toString()} base units of token ${sh(target)} from ${sh(from)} to ${sh(to)}` };
    }
  } catch { /* the selector matched but the arguments don't decode: treat it as an unknown call */ }
  return { kind: "call", target, subjects: [{ role: "contract", address: target }], en: `Call function ${sel} on contract ${sh(target)}` };
}

/**
 * Read an EIP-712 signature request (what a wallet shows for "sign this permit"). ERC-2612 Permit, Permit2's
 * PermitSingle / PermitBatch / PermitTransferFrom, and anything else whose message names a `spender` or `operator`.
 * A permit moves nothing when signed, but whoever holds the signature can submit it later: it's an allowance.
 */
export function readTypedData(typed: unknown): CallIntent {
  const t = (typed && typeof typed === "object" ? typed : {}) as { primaryType?: unknown; domain?: { verifyingContract?: unknown; name?: unknown }; message?: Record<string, unknown> };
  const m = (t.message && typeof t.message === "object" ? t.message : {}) as Record<string, unknown>;
  const verifying = isAddress(String(t.domain?.verifyingContract ?? ""), { strict: false }) ? A(t.domain!.verifyingContract) : undefined;
  const primary = String(t.primaryType ?? "");
  const big = (v: unknown) => { try { return BigInt(String(v)); } catch { return null; } };
  const subjects: Subject[] = [];
  const add = (role: Role, who: unknown, token?: unknown, amount?: unknown) => {
    if (!isAddress(String(who ?? ""), { strict: false })) return;
    const n = amount === undefined ? null : big(amount);
    subjects.push({
      role, address: A(who),
      ...(isAddress(String(token ?? ""), { strict: false }) ? { token: A(token) } : {}),
      ...(n !== null ? { amount: n.toString(), ...(n >= HUGE ? { unlimited: true } : {}), ...(n === 0n ? { revoke: true } : {}) } : {}),
    });
  };
  if (primary === "PermitSingle" || primary === "PermitBatch") {
    const details = Array.isArray(m.details) ? m.details : [m.details];
    for (const d of details as Record<string, unknown>[]) add("spender", m.spender, d?.token, d?.amount);
  } else if (primary === "PermitTransferFrom" || primary === "PermitBatchTransferFrom") {
    const perm = Array.isArray(m.permitted) ? m.permitted : [m.permitted];
    for (const p of perm as Record<string, unknown>[]) add("spender", m.spender, p?.token, p?.amount);
  } else if (m.spender !== undefined) {
    add("spender", m.spender, verifying, m.value ?? m.amount ?? (m.allowed === true ? 2n ** 256n - 1n : undefined));
  } else if (m.operator !== undefined) {
    add("operator", m.operator, verifying);
  }
  if (!subjects.length) return { kind: "none", ...(verifying ? { target: verifying } : {}), subjects: [], en: `A ${primary || "typed"} signature that names no spender or operator` };
  const s = subjects[0];
  return {
    kind: s.role === "operator" ? "operator" : "permit", fn: primary || "Permit", ...(verifying ? { target: verifying } : {}), subjects,
    en: s.role === "operator" ? `Sign a permission letting ${sh(s.address)} act for you` : `Sign a permit letting ${sh(s.address)} spend ${s.unlimited ? "an unlimited amount" : s.amount ? s.amount + " base units" : "your tokens"}${s.token ? ` of token ${sh(s.token)}` : ""}`,
  };
}

/** The addresses worth a web check: each once, revokes left out (taking an allowance away needs no warning). */
export function toCheck(intent: CallIntent): Subject[] {
  const seen = new Set<string>();
  return intent.subjects.filter((s) => !s.revoke && !seen.has(s.address.toLowerCase()) && !!seen.add(s.address.toLowerCase()));
}
