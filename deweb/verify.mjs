// Read-only check that the DeWEB edition on X Layer is exactly the build this repository published:
//   1. reads index.html back from circuit #15's container on the SiteRegistry, chunk by chunk, and hashes the bytes;
//   2. compares that hash with the one the SiteRegistry stores and the one pinned in published.json
//      (and says whether the current local build is newer, i.e. due a republish);
//   3. checks the name 15.2.272.tape is live for that container.
// No keys, no transactions. Exits 1 on any mismatch, so CI fails if the chain and the repo ever drift apart.
//   node verify.mjs [--rpc https://rpc.xlayer.tech]
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createPublicClient, http, parseAbi } from "viem";
import { xLayer } from "viem/chains";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const RPC = arg("--rpc", "https://rpc.xlayer.tech");
const PROCESSOR = "0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355", CIRCUIT = 15n, NAME = "15.2.272.tape", PATH = "index.html";
const OPENER = "0x536adD8F30f03b69f6fbF29d425A816A0dC50106";
const SITES = "0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6";
const BINDING = "0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9";
const STEP = 24_000;

const openerAbi = parseAbi(["function accountOf(address circuits, uint256 tokenId) view returns (address)"]);
const sitesAbi = parseAbi([
  "function fileInfo(address container, string path) view returns (uint32 size, string contentType, bytes32 sha256Hash, uint40 updatedAt, uint256 chunkCount)",
  "function readRange(address container, string path, uint256 offset, uint256 len) view returns (bytes)",
]);
const bindingAbi = parseAbi(["function isLive(string name, address container) view returns (bool)"]);

const pub = createPublicClient({ chain: { ...xLayer, rpcUrls: { default: { http: [RPC] } } }, transport: http(RPC, { timeout: 60_000, retryCount: 4 }) });
const sha = (b) => `0x${createHash("sha256").update(b).digest("hex")}`;
const fail = (m) => { console.error(`✗ ${m}`); process.exitCode = 1; };

const container = await pub.readContract({ address: OPENER, abi: openerAbi, functionName: "accountOf", args: [PROCESSOR, CIRCUIT] });
const [size, contentType, stored, updatedAt, chunkCount] = await pub.readContract({ address: SITES, abi: sitesAbi, functionName: "fileInfo", args: [container, PATH] });
console.log(`container   ${container} (circuit #${CIRCUIT} on ${PROCESSOR})`);
console.log(`on chain    ${PATH}: ${size} bytes, ${contentType}, ${chunkCount} chunks, updated ${new Date(Number(updatedAt) * 1000).toISOString()}`);

const parts = [];
for (let off = 0; off < size; off += STEP) {
  const hex = await pub.readContract({ address: SITES, abi: sitesAbi, functionName: "readRange", args: [container, PATH, BigInt(off), BigInt(Math.min(STEP, size - off))] });
  parts.push(Buffer.from(hex.slice(2), "hex"));
}
const bytes = Buffer.concat(parts);
const readBack = sha(bytes);
console.log(`read back   ${bytes.length} bytes, sha256 ${readBack}`);
console.log(`registry    sha256 ${stored}`);
if (bytes.length !== size) fail(`read ${bytes.length} bytes, the registry says ${size}`);
if (readBack !== stored) fail("the bytes read back don't match the hash the SiteRegistry stores");

// the published build is pinned in published.json: the chain copy must match it exactly
const pinned = JSON.parse(readFileSync(new URL("./published.json", import.meta.url), "utf8"));
console.log(`published   ${pinned.bytes} bytes, sha256 ${pinned.sha256} (${pinned.publishedAt})`);
if (readBack !== pinned.sha256) fail("the page on X Layer isn't the build this repository published");
// a newer local build is fine: it only means the page is due a republish
let local = null;
try { local = readFileSync(new URL("./dist/index.html", import.meta.url)); } catch { /* not built in this run */ }
if (local) console.log(`local build ${local.length} bytes, sha256 ${sha(local)}${sha(local) === readBack ? " (the same as on chain)" : " (newer than the chain copy: due a republish)"}`);
const live = await pub.readContract({ address: BINDING, abi: bindingAbi, functionName: "isLive", args: [NAME, container] });
console.log(`name        ${NAME} live for this container: ${live}`);
if (!live) fail(`${NAME} isn't live for circuit #15's container`);
if (!process.exitCode) console.log("✓ the DeWEB edition on X Layer is byte-for-byte the published build, and its name is live");
