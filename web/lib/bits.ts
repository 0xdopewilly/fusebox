import type { Hex } from "viem";

/** A socket pin: [name, width in bits, meaning]. TAP-02 packs input bit i as bit (i % 8) of byte (i / 8), pins in order, each least-significant bit first. */
export type Pin = readonly [string, number, string];

export function bitsOf(hex: string, n: number): number[] {
  const h = hex.replace(/^0x/, "");
  const bytes = Array.from({ length: Math.ceil(h.length / 2) }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16) || 0);
  return Array.from({ length: n }, (_, i) => ((bytes[i >> 3] ?? 0) >> (i & 7)) & 1);
}

export function hexOf(bits: number[]): Hex {
  const bytes = new Uint8Array(Math.max(1, Math.ceil(bits.length / 8)));
  bits.forEach((b, i) => { if (b) bytes[i >> 3] |= 1 << (i & 7); });
  return `0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** The named fields a wallet packed into a fuse's input bytes. */
export function unpack(hex: string, pins: readonly Pin[]): { name: string; width: number; value: number; say: string }[] {
  const total = pins.reduce((s, p) => s + p[1], 0);
  const bits = bitsOf(hex, total);
  let at = 0;
  return pins.map(([name, width, say]) => {
    let v = 0;
    for (let k = 0; k < width; k++) v |= bits[at + k] << k;
    at += width;
    return { name, width, value: v, say };
  });
}

export function pack(values: Record<string, number>, pins: readonly Pin[]): Hex {
  const bits: number[] = [];
  for (const [name, width] of pins) { const v = values[name] ?? 0; for (let k = 0; k < width; k++) bits.push((v >> k) & 1); }
  return hexOf(bits);
}

/** A latch state of `n` bits as the processor's step() takes it. */
export const stateHex = (s: number, n: number): Hex => hexOf(Array.from({ length: n }, (_, k) => (s >> k) & 1));

/** The first output bit (every Fusebox fuse has one output: 1 lets the payment through). */
export const outBit = (hex: string) => bitsOf(hex, 1)[0];
