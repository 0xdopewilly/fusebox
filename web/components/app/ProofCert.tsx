"use client";
import certs from "@/lib/certificates.json";
import { useLang } from "@/lib/i18n";

const C = certs as Record<string, { keccak256: string; method: string; cases: string; proved: boolean }>;
const fmt = (n: string) => BigInt(n).toLocaleString("en-US");

/**
 * A fuse's proof certificate (circuits/scripts/certificates.ts): its TAP-02 bytes proved against its rule on every
 * input, and the bytes' keccak-256, compared here with the hash the FuseRegistry pinned on X Layer at listing. A match
 * means the certificate is about exactly the circuit that runs on mainnet.
 */
export default function ProofCert({ fuseId, pinned }: { fuseId: number; pinned: string }) {
  const { t } = useLang();
  const c = C[String(fuseId)];
  if (!c) return null;
  const match = c.keccak256.toLowerCase() === pinned.toLowerCase();
  const how = c.method === "bdd-equivalence" ? t("by BDD equivalence", "通过 BDD 等价性") : c.method === "every-state-and-input" ? t("every state and input", "所有状态与输入") : t("exhaustively", "穷举");
  return (
    <div className={`pcert${match && c.proved ? " ok" : " bad"}`}>
      <div className="m pcert-k">{t("Proof certificate", "证明证书")}</div>
      <p className="pcert-big">{c.proved ? t(<>Proved on <b>all {fmt(c.cases)}</b> inputs</>, <>已在<b>全部 {fmt(c.cases)} 种</b>输入上证明</>) : t("Proof failed", "证明失败")} <span className="m mute">({how})</span></p>
      <p className="m pcert-h">{match
        ? t(<>✓ The certificate&apos;s netlist hash equals the one pinned on X Layer: {c.keccak256.slice(0, 12)}…{c.keccak256.slice(-6)}</>, <>✓ 证书中的网表哈希与 X Layer 上锁定的一致：{c.keccak256.slice(0, 12)}…{c.keccak256.slice(-6)}</>)
        : t("✗ The certificate's netlist hash differs from the one pinned on X Layer", "✗ 证书中的网表哈希与 X Layer 上锁定的不一致")}</p>
      <a className="m pcert-dl" href={`/certificates/${fuseId}.json`} download={`fusebox-fuse-${fuseId}-certificate.json`}>{t("Download the certificate (JSON) ↓", "下载证书（JSON）↓")}</a>
    </div>
  );
}
