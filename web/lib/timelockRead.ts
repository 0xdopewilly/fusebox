import "server-only";
import type { Address, Hex } from "viem";
import { client, DEPLOYMENT } from "./chain";
import { fuseboxTimelockAbi, fuseboxTimelockFactoryAbi } from "./abi";
import { OP_STATES, type TimelockView } from "./timelock";

const FACTORY = (DEPLOYMENT as { timelock?: { factory: Address } }).timelock?.factory;

/** The settings and queue of the Fusebox timelock that owns a wallet, if its owner is one (made by our factory). */
export async function timelockBehind(owner: Address | null | undefined): Promise<TimelockView | null> {
  if (!FACTORY || !owner) return null;
  const genuine = await client.readContract({ address: FACTORY, abi: fuseboxTimelockFactoryAbi, functionName: "isTimelock", args: [owner] }).catch(() => false);
  if (!genuine) return null;
  const T = { address: owner, abi: fuseboxTimelockAbi } as const;
  const [o, g, d, ops] = await Promise.all([
    client.readContract({ ...T, functionName: "owner" }),
    client.readContract({ ...T, functionName: "guardian" }),
    client.readContract({ ...T, functionName: "delay" }),
    client.readContract({ ...T, functionName: "ops" }),
  ]);
  return {
    address: owner, owner: o as Address, guardian: g as Address, delay: Number(d),
    ops: (ops as readonly { target: Address; eta: bigint; state: number; value: bigint; data: Hex }[]).map((x, id) => ({
      id, target: x.target, eta: Number(x.eta), state: OP_STATES[x.state] ?? "queued", value: x.value.toString(), data: x.data,
    })),
  };
}

/** Who really controls each wallet: its owner, or, when that owner is a Fusebox timelock, the timelock's owner. */
export async function controllersOf(owners: (Address | null)[]): Promise<(Address | null)[]> {
  if (!FACTORY) return owners;
  return Promise.all(owners.map(async (o) => {
    if (!o) return o;
    const genuine = await client.readContract({ address: FACTORY, abi: fuseboxTimelockFactoryAbi, functionName: "isTimelock", args: [o] }).catch(() => false);
    if (!genuine) return o;
    return (await client.readContract({ address: o, abi: fuseboxTimelockAbi, functionName: "owner" }).catch(() => o)) as Address;
  }));
}

/** A genuine Fusebox timelock's owner and guardian, or null for any other address. */
export async function timelockRoles(addr: Address): Promise<{ owner: Address; guardian: Address } | null> {
  if (!FACTORY) return null;
  const genuine = await client.readContract({ address: FACTORY, abi: fuseboxTimelockFactoryAbi, functionName: "isTimelock", args: [addr] }).catch(() => false);
  if (!genuine) return null;
  const T = { address: addr, abi: fuseboxTimelockAbi } as const;
  const [owner, guardian] = await Promise.all([client.readContract({ ...T, functionName: "owner" }), client.readContract({ ...T, functionName: "guardian" })]);
  return { owner: owner as Address, guardian: guardian as Address };
}
