import index from "./deployments/mainnet-index.json";
import { IS_FORK } from "./chain";

/**
 * What a sweep has to read between two blocks. Up to the committed index (scripts/index-logs.mjs, refreshed on every
 * deploy) only the blocks it lists: every block that holds any Fusebox event (decisions, new wallets, payees, agents,
 * listings) from the registries, the factories and every wallet they made. Past the index, every block. So a sweep
 * that fell behind catches up in one run instead of 18,000 blocks at a time.
 */
const I = index as { blocks: number[]; scannedTo: number };
const indexed = IS_FORK ? -1 : I.scannedTo;

/** The last block a sweep starting at `from` should read this run: MAX_SPAN unindexed blocks, at most up to `head`. */
export function sweepEnd(from: number, head: number, maxSpan: number): number {
  return Math.min(head, Math.max(from, indexed + 1) + maxSpan - 1);
}

/** [from, to] as getLogs windows of at most `step` blocks: indexed blocks one by one, the rest in steps. */
export function sweepWindows(from: number, to: number, step: number): [number, number][] {
  const out: [number, number][] = [];
  if (from <= indexed) {
    for (const b of I.blocks) if (b >= from && b <= Math.min(to, indexed)) out.push([b, b]);
    from = indexed + 1;
  }
  for (let a = from; a <= to; a += step) out.push([a, Math.min(to, a + step - 1)]);
  return out;
}

/**
 * Reads [from, to] window by window until `deadline` (a Date.now() time), so a sweep never runs into its function's
 * time limit. Returns what it read and the last block it fully read: a sweep saves exactly that as its cursor and the
 * next run carries on from there. Blocks skipped between indexed windows hold no Fusebox events, so they count as read.
 */
export async function readUntil<T>(from: number, to: number, step: number, deadline: number, read: (a: number, b: number) => Promise<T[]>): Promise<{ items: T[]; to: number }> {
  const items: T[] = [];
  for (const [a, b] of sweepWindows(from, to, step)) {
    if (Date.now() > deadline) return { items, to: a - 1 };
    items.push(...(await read(a, b)));
  }
  return { items, to };
}
