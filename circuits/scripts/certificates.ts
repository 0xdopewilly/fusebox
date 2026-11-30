/**
 * Proof certificates for the nine live fuses: one JSON per fuse in web/public/certificates/, plus an index the app
 * reads. Each proves the circuit's encoded TAP-02 bytes against the fuse's rule, the same way the test suite does:
 * - combinational fuses up to 30 inputs: every input vector (bitsliced);
 * - the two 33-input Payee Guard designs: BDD equivalence over all 2^33 inputs;
 * - fuses with LATCHes: every (state, input) pair for one beat;
 * - and the keccak-256 of the bytes, which the app compares with the hash the FuseRegistry pinned at listing.
 *   node scripts/certificates.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { APPROVAL_2OF3, BREAKER, DAILY_CAP, PAYEE_GUARD, REPEAT_GUARD, SOCKET_PAYEE_GUARD, fieldsFromBits, type FuseDesign } from "../src/fuses.ts";
import { LEAD_APPROVER, PER_PAYMENT_CAP, STRICT_PAYEES, TWO_STRIKE_BREAKER } from "../src/rivals.ts";
import { beat, compileBitsliced, load } from "../src/tap02.ts";
import { keccak256Hex } from "../src/keccak.ts";
import { Bdd } from "../src/optimize.ts";
import { circuitBdd, compare, orderFor, symLe, symOf, type Sym } from "../src/symbolic.ts";

const PROCESSOR = "0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355";
const LIVE: [FuseDesign, number, number, string][] = [
  [DAILY_CAP, 1, 15, "spent + amount <= cap"],
  [PAYEE_GUARD, 2, 16, "listed AND (age >= cooldown OR amount <= trial)"],
  [BREAKER, 3, 17, "out = NOT blown' AND NOT (attempt AND suspect); blown' = set OR (attempt AND suspect) OR (blown AND NOT clear)"],
  [APPROVAL_2OF3, 4, 18, "amount <= threshold OR at least two of three approvals"],
  [REPEAT_GUARD, 5, 21, "NOT repeat OR cleared"],
  [PER_PAYMENT_CAP, 6, 22, "amount <= cap (today's spend ignored)"],
  [STRICT_PAYEES, 7, 23, "listed AND age >= cooldown"],
  [TWO_STRIKE_BREAKER, 8, 24, "the first payment to a stranger is refused and remembered; the second blows the breaker; the owner's reset clears both"],
  [LEAD_APPROVER, 9, 25, "amount <= threshold OR (seat 1 AND another approval)"],
];
const LANE = [0xaaaaaaaa | 0, 0xcccccccc | 0, 0xf0f0f0f0 | 0, 0xff00ff00 | 0, 0xffff0000 | 0];

/** every input vector of a combinational fuse, bitsliced: returns [cases, mismatches] */
function exhaustive(f: FuseDesign, bytes: Uint8Array, nIn: number, nOut: number): [bigint, number] {
  const c = load(bytes, nIn, nOut);
  if (nIn < 5) {
    let bad = 0;
    for (let i = 0; i < 2 ** nIn; i++) {
      const bits = Array.from({ length: nIn }, (_, k) => (i >> k) & 1);
      if (beat(c, [], bits).outputs[0] !== f.spec(fieldsFromBits(f.socket, bits), []).out) bad++;
    }
    return [BigInt(2 ** nIn), bad];
  }
  const ev = compileBitsliced(c);
  const words = new Int32Array(nIn);
  for (let i = 0; i < 5; i++) words[i] = LANE[i];
  const batches = 2 ** (nIn - 5);
  let bad = 0;
  for (let b = 0; b < batches; b++) {
    for (let i = 5; i < nIn; i++) words[i] = (b >>> (i - 5)) & 1 ? -1 : 0;
    const out = ev(words)[0];
    for (let lane = 0; lane < 32; lane++) {
      const idx = b * 32 + lane;
      const fields: Record<string, number> = {};
      for (const p of f.socket.pins) fields[p.name] = (idx >>> p.offset) & ((1 << p.width) - 1);
      if (((out >>> lane) & 1) !== f.spec(fields, []).out) bad++;
    }
  }
  return [BigInt(batches * 32), bad];
}

/** every (state, input) pair for one beat of a fuse with LATCHes */
function everyBeat(f: FuseDesign, bytes: Uint8Array, nIn: number, nOut: number): [bigint, number] {
  const c = load(bytes, nIn, nOut);
  let bad = 0, cases = 0;
  for (let q = 0; q < 2 ** f.nState; q++)
    for (let i = 0; i < 2 ** nIn; i++) {
      const state = Array.from({ length: f.nState }, (_, k) => (q >> k) & 1), bits = Array.from({ length: nIn }, (_, k) => (i >> k) & 1);
      const r = beat(c, state, bits), want = f.spec(fieldsFromBits(f.socket, bits), state);
      cases++;
      if (r.outputs[0] !== want.out || r.newState.join() !== want.newState.join()) bad++;
    }
  return [BigInt(cases), bad];
}

/** BDD equivalence over all 2^33 inputs of the Payee Guard socket */
function bddProof(bytes: Uint8Array, strict: boolean): [bigint, bigint] {
  const s = SOCKET_PAYEE_GUARD;
  const bdd = new Bdd(2_000_000), levelOf = orderFor(s.nIn, s.pins, [["age", "cooldown"], ["amount", "trial"]]);
  const bus = (name: string) => { const p = s.pins.find((q) => q.name === name)!; return Array.from({ length: p.width }, (_, k) => bdd.variable(levelOf[p.offset + k])); };
  const z: Sym = symOf(bdd);
  const rule = strict ? z.and(bus("listed")[0], symLe(z, bus("cooldown"), bus("age")))
    : z.and(bus("listed")[0], z.or(symLe(z, bus("cooldown"), bus("age")), symLe(z, bus("amount"), bus("trial"))));
  const circuit = circuitBdd(bdd, bytes, s.nIn, levelOf);
  if (circuit === null) throw new Error("circuit not representable");
  const r = compare(bdd, circuit, rule, s.nIn, levelOf);
  return [2n ** BigInt(s.nIn), BigInt(r.mismatches)];
}

// deterministic output: CI re-runs this and fails if a certificate changes
const out = new URL("../../web/public/certificates/", import.meta.url);
mkdirSync(out, { recursive: true });
const index: Record<number, { keccak256: string; method: string; cases: string; proved: boolean }> = {};
for (const [f, fuseId, circuitId, rule] of LIVE) {
  const n = f.build();
  const t0 = Date.now();
  let method: string, cases: bigint, mismatches: bigint;
  if (f.socket === SOCKET_PAYEE_GUARD) { method = "bdd-equivalence"; [cases, mismatches] = bddProof(n.bytes, f === STRICT_PAYEES); }
  else if (f.nState > 0) { method = "every-state-and-input"; const [c, b] = everyBeat(f, n.bytes, n.nIn, n.nOut); cases = c; mismatches = BigInt(b); }
  else { method = "exhaustive"; const [c, b] = exhaustive(f, n.bytes, n.nIn, n.nOut); cases = c; mismatches = BigInt(b); }
  const keccak = `0x${keccak256Hex(n.bytes).replace(/^0x/, "")}`;
  const cert = {
    format: "fusebox-proof/1",
    fuse: { id: fuseId, key: f.key, title: f.title, story: f.story },
    circuit: { chainId: 196, processor: PROCESSOR, id: circuitId },
    netlist: { encoding: "TAP-02", bytes: n.bytes.length, keccak256: keccak, inputs: n.nIn, outputs: n.nOut, latches: f.nState },
    rule,
    proof: { method, cases: cases.toString(), mismatches: mismatches.toString(), result: mismatches === 0n ? "proved" : "FAILED" },
    tool: { repo: "https://github.com/0xdopewilly/fusebox", path: "circuits/scripts/certificates.ts" },
    check: "Read the circuit's bytes from TapeOut's processor (or the hash the FuseRegistry pinned when the fuse was listed): their keccak-256 must equal netlist.keccak256. Re-run: cd circuits && node scripts/certificates.ts",
  };
  writeFileSync(new URL(`${fuseId}.json`, out), JSON.stringify(cert, null, 2) + "\n");
  index[fuseId] = { keccak256: keccak, method, cases: cases.toString(), proved: mismatches === 0n };
  console.log(`fuse ${fuseId} ${f.title.padEnd(20)} #${circuitId}  ${method.padEnd(22)} ${cases.toString().padStart(11)} cases  ${mismatches === 0n ? "proved" : `FAILED (${mismatches})`}  ${keccak.slice(0, 12)}…  ${Date.now() - t0} ms`);
}
writeFileSync(new URL("../../web/lib/certificates.json", import.meta.url), JSON.stringify(index, null, 1) + "\n");
