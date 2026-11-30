"use client";
import Link from "next/link";
import { useState } from "react";
import { DEP } from "@/lib/client-chain";
import { OKLINK, short } from "@/lib/hooks";
import { useLang } from "@/lib/i18n";

/**
 * "Official Fusebox wallet": anyone opening a shared wallet link sees that a Fusebox factory made this address, so its
 * fuses come from Fusebox's registry and run on TapeOut's trusted processor. The server only returns a snapshot for an
 * address a Fusebox factory's isWallet() vouches for; an address that fails is shown NotFusebox instead.
 */
export function OfficialBadge({ version, registry, compact = false }: { version?: "v1" | "v2"; registry: string; compact?: boolean }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const factory = version === "v1" ? (DEP as { factory: string }).factory : (DEP.v2 as { factory: string }).factory;
  return (
    <span className={`official m${compact ? " compact" : ""}`}>
      <button type="button" className="official-b" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={t("Made by a Fusebox factory: its fuses come from the official registry", "由 Fusebox 工厂合约创建：保险丝来自官方注册表")}>
        <span aria-hidden="true">✓</span> {t("Official Fusebox wallet", "官方 Fusebox 钱包")}{version ? ` · ${version}` : ""}
      </button>
      {open && (
        <span className="official-d" role="note">
          {t("Made by", "创建者")} <a href={`${OKLINK}/address/${factory}`} target="_blank" rel="noreferrer">FuseboxFactory {version ?? "v2"} {short(factory)} ↗</a>
          {" · "}{t("fuses from", "保险丝来自")} <a href={`${OKLINK}/address/${registry}`} target="_blank" rel="noreferrer">FuseRegistry {short(registry)} ↗</a>
          {" · "}{t("checked on TapeOut's processor", "在 TapeOut 处理器上检查")}
        </span>
      )}
    </span>
  );
}

/** What a link to any other address gets: a plain warning, not an endless "can't reach X Layer". */
export function NotFusebox({ address }: { address: string }) {
  const { t } = useLang();
  return (
    <div className="notfb" role="alert">
      <p className="m notfb-k">{t("Not a Fusebox wallet", "不是 Fusebox 钱包")}</p>
      <h2 className="disp">{t("No Fusebox factory made this address.", "没有任何 Fusebox 工厂合约创建过这个地址。")}</h2>
      <p>{t(<>
        <span className="m">{address}</span> isn&apos;t a Fusebox wallet, so no fuses check its payments. If someone sent you this link as a Fusebox wallet, don&apos;t send it money on that promise.
      </>, <>
        <span className="m">{address}</span> 不是 Fusebox 钱包，它的付款不会经过任何保险丝检查。如果有人把这个链接当作 Fusebox 钱包发给你，请不要因此向它转账。
      </>)}</p>
      <p className="notfb-go"><Link className="btn lime" href="/app/new">{t("Wire up a real one", "搭建一个真正的钱包")}</Link> <Link className="btn" href="/app/mine">{t("My wallets", "我的钱包")}</Link></p>
    </div>
  );
}
