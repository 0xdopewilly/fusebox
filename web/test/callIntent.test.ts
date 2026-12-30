// node --test test/callIntent.test.ts  What a call or a signature hands over, decoded by selector.
import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeFunctionData, maxUint256, parseAbi } from "viem";
import { PERMIT2, readCall, readTypedData, toCheck } from "../lib/callIntent.ts";

const USDT0 = "0x779Ded0c9e1022225f8E0630b35a9b54bE713736";
const DRAINER = "0x00001f78189bE22C3498cFF1B8e02272C3220000";
const ROUTER = "0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af";
const WALLET = "0x0Db0457715a6445D8a65F820d717a6B39Be66800";
const abi = parseAbi([
  "function approve(address,uint256)", "function increaseAllowance(address,uint256)", "function setApprovalForAll(address,bool)",
  "function approve(address,address,uint160,uint48)", "function permit(address,address,uint256,uint256,uint8,bytes32,bytes32)",
  "function transfer(address,uint256)", "function transferFrom(address,address,uint256)",
  "function execute(address,uint256,bytes)", "function queue(address,uint256,bytes)", "function swap(uint256)",
]);
const enc = (functionName: string, args: unknown[]) => encodeFunctionData({ abi, functionName, args } as never);

test("an unlimited approve names the spender, the token and 'unlimited'", () => {
  const c = readCall(USDT0, enc("approve", [DRAINER, maxUint256]));
  assert.equal(c.kind, "allowance");
  assert.equal(c.fn, "approve");
  assert.equal(c.subjects[0].role, "spender");
  assert.equal(c.subjects[0].address, DRAINER);
  assert.equal(c.subjects[0].token, USDT0);
  assert.equal(c.subjects[0].unlimited, true);
  assert.match(c.en, /unlimited amount/);
});

test("a small approve isn't unlimited; approve(0) is a revoke and needs no check", () => {
  const small = readCall(USDT0, enc("approve", [ROUTER, 5_000_000n]));
  assert.equal(small.subjects[0].unlimited, undefined);
  assert.equal(small.subjects[0].amount, "5000000");
  const revoke = readCall(USDT0, enc("approve", [DRAINER, 0n]));
  assert.equal(revoke.subjects[0].revoke, true);
  assert.deepEqual(toCheck(revoke), []);
});

test("increaseAllowance, setApprovalForAll and Permit2 approve are all found", () => {
  assert.equal(readCall(USDT0, enc("increaseAllowance", [DRAINER, 10n])).subjects[0].address, DRAINER);
  const op = readCall(ROUTER, enc("setApprovalForAll", [DRAINER, true]));
  assert.equal(op.kind, "operator");
  assert.equal(op.subjects[0].role, "operator");
  assert.equal(readCall(ROUTER, enc("setApprovalForAll", [DRAINER, false])).subjects[0].revoke, true);
  const p2 = readCall(PERMIT2, enc("approve", [USDT0, DRAINER, 2n ** 160n - 1n, 0]));
  assert.equal(p2.fn, "Permit2.approve");
  assert.equal(p2.subjects[0].token, USDT0, "Permit2 names the token in its arguments");
  assert.equal(p2.subjects[0].unlimited, true);
});

test("a permit transaction is read as an allowance to its spender", () => {
  const z = `0x${"00".repeat(32)}`;
  const c = readCall(USDT0, enc("permit", [WALLET, DRAINER, maxUint256, 1n, 27, z, z]));
  assert.equal(c.kind, "permit");
  assert.equal(c.subjects[0].address, DRAINER);
});

test("a Fusebox wallet's execute and a timelock's queue are unwrapped to the real call", () => {
  const inner = enc("approve", [DRAINER, maxUint256]);
  const viaExecute = readCall(WALLET, enc("execute", [USDT0, 0n, inner]));
  assert.equal(viaExecute.via, "execute");
  assert.equal(viaExecute.target, USDT0);
  assert.equal(viaExecute.subjects[0].address, DRAINER);
  const viaQueue = readCall("0x1111111111111111111111111111111111111111", enc("queue", [WALLET, 0n, enc("execute", [USDT0, 0n, inner])]));
  assert.equal(viaQueue.subjects[0].address, DRAINER, "queue → execute → approve");
});

test("transfers name a recipient; any other call names its contract", () => {
  const t = readCall(USDT0, enc("transfer", [ROUTER, 1n]));
  assert.equal(t.kind, "transfer");
  assert.equal(t.subjects[0].role, "recipient");
  const other = readCall(ROUTER, enc("swap", [1n]));
  assert.equal(other.kind, "call");
  assert.deepEqual(other.subjects.map((s) => [s.role, s.address]), [["contract", ROUTER]]);
  assert.equal(readCall(ROUTER, "0x").kind, "none");
});

test("bad input is refused, and a matching selector with junk arguments is an unknown call, not a crash", () => {
  assert.throws(() => readCall("nope", "0x"));
  assert.throws(() => readCall(USDT0, "0xzz"));
  assert.equal(readCall(USDT0, "0x095ea7b3").kind, "call");
});

test("EIP-712 permits: ERC-2612, Permit2 single and batch, and an operator permission", () => {
  const erc2612 = readTypedData({ primaryType: "Permit", domain: { name: "USD₮0", verifyingContract: USDT0 }, message: { owner: WALLET, spender: DRAINER, value: maxUint256.toString(), nonce: 0, deadline: 9e9 } });
  assert.equal(erc2612.kind, "permit");
  assert.equal(erc2612.subjects[0].address, DRAINER);
  assert.equal(erc2612.subjects[0].token, USDT0);
  assert.equal(erc2612.subjects[0].unlimited, true);
  const single = readTypedData({ primaryType: "PermitSingle", domain: { verifyingContract: PERMIT2 }, message: { details: { token: USDT0, amount: "1000", expiration: 0, nonce: 0 }, spender: ROUTER, sigDeadline: 1 } });
  assert.deepEqual([single.subjects[0].address, single.subjects[0].token, single.subjects[0].amount], [ROUTER, USDT0, "1000"]);
  const batch = readTypedData({ primaryType: "PermitBatch", message: { details: [{ token: USDT0, amount: "1" }, { token: ROUTER, amount: "2" }], spender: DRAINER } });
  assert.equal(batch.subjects.length, 2);
  assert.equal(toCheck(batch).length, 1, "the same spender is checked once");
  assert.equal(readTypedData({ primaryType: "Mail", message: { contents: "hi" } }).kind, "none");
  assert.equal(readTypedData(null).kind, "none");
});
