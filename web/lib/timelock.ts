import { decodeFunctionData, formatUnits, type Address, type Hex } from "viem";
import { fuseboxTimelockAbi, fuseboxWalletAbi } from "./abi";
import { erc20Abi } from "./erc20";
import { describe } from "./sockets";
import { readCall } from "./callIntent";

/**
 * Owner Timelock: a FuseboxTimelock that owns a wallet. Tightening (freeze, pause, switch an agent off, drop a payee)
 * happens at once; every other owner call waits `delay` in public, and the owner or the guardian can cancel it.
 * Shared by the server (reads) and the browser (labels and the console's routing).
 */
export type OpState = "queued" | "done" | "cancelled";
export interface TimelockOp { id: number; target: Address; eta: number; state: OpState; value: string; data: Hex }
export interface TimelockView { address: Address; owner: Address; guardian: Address; delay: number; ops: TimelockOp[] }

export const OP_STATES: OpState[] = ["queued", "queued", "done", "cancelled"]; // contract enum: None, Queued, Done, Cancelled
export const GRACE = 14 * 86400;

/** The wallet calls a timelock runs at once (each maps to its own timelock function). */
export const INSTANT: Record<string, (args: readonly unknown[]) => boolean> = {
  freeze: () => true,
  setPaused: (a) => a[0] === true,
  setAgent: (a) => a[1] === false,
  removePayee: () => true,
};

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const sh = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (v: bigint) => `${+formatUnits(v, 6)} USD₮0`;

/** "24 h", "3 d", "45 min": a delay or a countdown in plain words. */
export function span(sec: number, zh = false): string {
  const s = Math.max(0, Math.round(sec));
  if (s >= 2 * 86400 && s % 86400 === 0) return zh ? `${s / 86400} 天` : `${s / 86400} d`;
  if (s >= 3600) { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return zh ? `${h} 小时${m ? ` ${m} 分` : ""}` : `${h} h${m ? ` ${m} min` : ""}`; }
  return zh ? `${Math.max(1, Math.round(s / 60))} 分钟` : `${Math.max(1, Math.round(s / 60))} min`;
}

/** One queued call in plain words, English and Chinese. Unknown calls show their target and selector. */
/** `fuses`: the wallet's installed fuses, so a limit change names the fuse and the new limit. */
export interface OpFuse { slot: number; name: string; socket: number; paramLabels?: { a?: string; b?: string } }
export function describeOp(op: { target: Address; data: Hex; value?: string }, wallet: Address | null, timelock: Address, usdt0: Address, fuses: OpFuse[] = []): { en: string; zh: string; loosens: boolean } {
  try {
    if (same(op.target, timelock)) {
      const { functionName: fn, args } = decodeFunctionData({ abi: fuseboxTimelockAbi, data: op.data });
      if (fn === "setDelay") return { en: `Change this timelock's delay to ${span(Number(args[0]))}`, zh: `把延迟改为 ${span(Number(args[0]), true)}`, loosens: true };
      if (fn === "setGuardian") return { en: Number(args[0]) === 0 ? "Remove the guardian" : `Make ${sh(args[0] as string)} the guardian`, zh: Number(args[0]) === 0 ? "移除守护人" : `把守护人改为 ${sh(args[0] as string)}`, loosens: true };
      if (fn === "setOwner") return { en: `Hand this timelock to ${sh(args[0] as string)}`, zh: `把时间锁交给 ${sh(args[0] as string)}`, loosens: true };
    }
    if (wallet && same(op.target, wallet)) {
      const { functionName: fn, args = [] } = decodeFunctionData({ abi: fuseboxWalletAbi, data: op.data });
      const a = args as readonly unknown[];
      switch (fn) {
        case "unfreeze": return { en: "Unfreeze: reset every breaker", zh: "解冻：重置所有熔断器", loosens: true };
        case "setPaused": return a[0] ? { en: "Pause the wallet", zh: "暂停钱包", loosens: false } : { en: "Unpause the wallet", zh: "取消暂停", loosens: true };
        case "pulse": { const f = fuses.find((x) => x.slot === Number(a[0])); return { en: `Reset ${f ? f.name : `the fuse in slot ${a[0]}`}`, zh: `重置 ${f ? f.name : `第 ${a[0]} 槽保险丝`}`, loosens: true }; }
        case "setFuseParams": {
          const p = a[1] as { a: number; b: number; unit: bigint }, f = fuses.find((x) => x.slot === Number(a[0]));
          if (f) { const to = describe(f.socket, Number(p.a), Number(p.b), formatUnits(p.unit, 6), f.paramLabels); return { en: `Change ${f.name} to: ${to}`, zh: `把 ${f.name} 改为：${to}`, loosens: true }; }
          return { en: `Change the limits of the fuse in slot ${a[0]} (a = ${p.a}, b = ${p.b})`, zh: `修改第 ${a[0]} 槽保险丝的限额（a = ${p.a}，b = ${p.b}）`, loosens: true };
        }
        case "addFuse": return { en: `Add fuse #${a[0]}`, zh: `添加保险丝 #${a[0]}`, loosens: false };
        case "removeFuse": { const f = fuses.find((x) => x.slot === Number(a[0])); return { en: `Remove ${f ? f.name : `the fuse in slot ${a[0]}`}`, zh: `移除 ${f ? f.name : `第 ${a[0]} 槽的保险丝`}`, loosens: true }; }
        case "setFuseMaxFee": return { en: `Change the fee ceiling of slot ${a[0]}`, zh: `修改第 ${a[0]} 槽的费用上限`, loosens: true };
        case "setAgent": return a[1] ? { en: `Add agent ${sh(a[0] as string)}`, zh: `添加智能体 ${sh(a[0] as string)}`, loosens: true } : { en: `Switch agent ${sh(a[0] as string)} off`, zh: `停用智能体 ${sh(a[0] as string)}`, loosens: false };
        case "addPayee": return { en: `Trust payee ${sh(a[0] as string)}`, zh: `信任收款方 ${sh(a[0] as string)}`, loosens: true };
        case "removePayee": return { en: `Drop payee ${sh(a[0] as string)}`, zh: `移除收款方 ${sh(a[0] as string)}`, loosens: false };
        case "setApprovers": return { en: "Change the approvers", zh: "更换审批人", loosens: true };
        case "setApprovalTtl": return { en: `Change how long approvals last`, zh: "修改审批有效期", loosens: true };
        case "clearRepeat": return { en: "Allow one repeat payment", zh: "允许一次重复付款", loosens: true };
        case "setToken": return { en: `${a[1] ? "Allow" : "Block"} token ${sh(a[0] as string)}`, zh: `${a[1] ? "允许" : "禁止"}代币 ${sh(a[0] as string)}`, loosens: !!a[1] };
        case "setDailyLimits": return { en: "Change the daily decision limits", zh: "修改每日决策上限", loosens: true };
        case "withdrawFeeBalance": return { en: `Withdraw ${usd(a[0] as bigint)} of prepaid fees to ${sh(a[1] as string)}`, zh: `把 ${usd(a[0] as bigint)} 预付费用提取到 ${sh(a[1] as string)}`, loosens: true };
        case "transferOwnership": return { en: `Hand the wallet to ${sh(a[0] as string)}`, zh: `把钱包移交给 ${sh(a[0] as string)}`, loosens: true };
        case "execute": {
          const [target, value, inner] = a as [Address, bigint, Hex];
          if (same(target, usdt0)) {
            try {
              const t = decodeFunctionData({ abi: erc20Abi, data: inner });
              if (t.functionName === "transfer") { const [to, amt] = t.args as [Address, bigint]; return { en: `Move ${usd(amt)} out to ${sh(to)}`, zh: `转出 ${usd(amt)} 到 ${sh(to)}`, loosens: true }; }
            } catch { /* not a transfer */ }
          }
          const it = readCall(target, inner);
          if (it.kind === "allowance" || it.kind === "operator" || it.kind === "permit") {
            const sub = it.subjects[0], tok = same(sub.token, usdt0) ? "USD₮0" : `token ${sh(sub.token ?? target)}`;
            if (it.kind === "operator") return sub.revoke ? { en: `Take away ${sh(sub.address)}'s control of collection ${sh(target)}`, zh: `收回 ${sh(sub.address)} 对合集 ${sh(target)} 的控制权`, loosens: false } : { en: `Let ${sh(sub.address)} move every item in collection ${sh(target)}`, zh: `允许 ${sh(sub.address)} 转移合集 ${sh(target)} 的所有物品`, loosens: true };
            if (sub.revoke) return { en: `Take away ${sh(sub.address)}'s allowance on ${tok}`, zh: `收回 ${sh(sub.address)} 对 ${tok} 的额度`, loosens: false };
            const amt = sub.unlimited ? null : same(sub.token, usdt0) ? usd(BigInt(sub.amount ?? "0")) : `${sub.amount} base units of ${tok}`;
            return { en: amt ? `Let ${sh(sub.address)} spend up to ${amt}` : `Let ${sh(sub.address)} spend unlimited ${tok}`, zh: amt ? `允许 ${sh(sub.address)} 动用最多 ${amt}` : `允许 ${sh(sub.address)} 无限额度动用 ${tok}`, loosens: true };
          }
          return { en: `Call ${sh(target)}${value ? ` with ${formatUnits(value, 18)} OKB` : ""}`, zh: `调用 ${sh(target)}${value ? `，附带 ${formatUnits(value, 18)} OKB` : ""}`, loosens: true };
        }
      }
    }
  } catch { /* fall through */ }
  return { en: `Call ${sh(op.target)} (${op.data.slice(0, 10)})`, zh: `调用 ${sh(op.target)}（${op.data.slice(0, 10)}）`, loosens: true };
}
