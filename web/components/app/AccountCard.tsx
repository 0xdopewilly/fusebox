"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { erc20Abi, formatUnits, getAddress, isAddress, parseUnits, type Address } from "viem";
import { DEP, pub } from "@/lib/client-chain";
import { OKLINK, short, useBlock } from "@/lib/hooks";
import { useMyWallets } from "@/lib/useMyWallets";
import { templateOf } from "@/lib/templates";
import { useWallet } from "./WalletProvider";
import { Glyph, Plate } from "./Pixel";
import Qr from "./Qr";
import { Scanner, TokenSeg, TxLine, useTx } from "./WalletMoney";
import { useLang } from "@/lib/i18n";

const USDT0 = DEP.usdt0 as Address;
type Tok = "usd" | "okb";
const DEC: Record<Tok, number> = { usd: 6, okb: 18 };
const GAS_LEFT = 20_000_000_000_000n; // 0.00002 OKB stays behind for the send's own gas
const okbFmt = (v: bigint | null) => { if (v === null) return "…"; const n = Number(formatUnits(v, 18)); return n === 0 ? "0" : n < 0.0001 ? "<0.0001" : n.toFixed(4); };
const usdFmt = (v: bigint | null) => (v === null ? "…" : Number(formatUnits(v, 6)).toFixed(2));
const amountOk = (s: string, d: number) => new RegExp(`^\\d+(\\.\\d{1,${d}})?$`).test(s.trim()) && Number(s) > 0;

/** Send OKB or USD₮0 from the connected account, like any wallet app: token, address (typed, pasted or scanned), amount. */
function SendForm({ account, usd, okb, onSent }: { account: Address; usd: bigint | null; okb: bigint | null; onSent: () => void }) {
  const { t } = useLang();
  const { write, send } = useWallet();
  const tx = useTx();
  const [tok, setTok] = useState<Tok>("usd");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [scan, setScan] = useState(false);
  const canScan = typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;
  const found = useCallback((a: Address) => { setTo(a); setScan(false); }, []);
  const bal = tok === "usd" ? usd : okb;
  const max = bal === null ? null : tok === "okb" ? (bal > GAS_LEFT ? bal - GAS_LEFT : 0n) : bal;
  const toOk = isAddress(to.trim(), { strict: false }) && to.trim().toLowerCase() !== account.toLowerCase();
  const amtOk = amountOk(amt, DEC[tok]);
  const value = amtOk ? parseUnits(amt.trim(), DEC[tok]) : 0n;
  const over = amtOk && max !== null && value > max;
  const busy = tx.st.phase === "sign" || tx.st.phase === "wait";
  useEffect(() => { if (tx.st.phase === "done") { onSent(); setAmt(""); } }, [tx.st.phase, onSent]);
  const go = () => tx.run(() => {
    const dest = getAddress(to.trim().toLowerCase());
    return tok === "okb" ? send(dest, value) : write({ address: USDT0, abi: erc20Abi, functionName: "transfer", args: [dest, value] });
  });
  return (
    <div className="wp-sheet mny">
      <TokenSeg value={tok} onChange={(k) => { setTok(k); setAmt(""); }} usd={usd} okb={okb} />
      <div className="mny-row">
        <input aria-label={t("Send to", "收款地址")} value={to} onChange={(e) => setTo(e.target.value)} placeholder={t("To: 0x…", "收款地址：0x…")} spellCheck={false} autoComplete="off" />
        {canScan && <button className="btn" onClick={() => setScan((s) => !s)} aria-label={t("Scan a QR code", "扫描二维码")}><Glyph name="qr" size={16} /></button>}
      </div>
      {scan && <Scanner onFound={found} onClose={() => setScan(false)} />}
      {to.trim() && !toOk && <div className="mny-st m bad">{to.trim().toLowerCase() === account.toLowerCase() ? t("That's your own address.", "这是你自己的地址。") : t("That isn't an X Layer address (0x and 40 characters).", "这不是有效的 X Layer 地址（0x 加 40 个字符）。")}</div>}
      <div className="mny-row">
        <input aria-label={t("Amount", "金额")} value={amt} onChange={(e) => setAmt(e.target.value)} placeholder={`0.00 ${tok === "usd" ? "USD₮0" : "OKB"}`} inputMode="decimal" />
        <button className="btn" disabled={!max} onClick={() => max && setAmt(formatUnits(max, DEC[tok]))}>{t("Max", "全部")}</button>
      </div>
      {over && <div className="mny-st m bad">{t("That's more than you hold.", "超出了你的余额。")}</div>}
      <button className="btn lime mny-go" disabled={!toOk || !amtOk || over || busy} onClick={go}>
        {busy ? t("Sending…", "发送中…") : toOk && amtOk ? t(`Send ${amt.trim()} ${tok === "usd" ? "USD₮0" : "OKB"} to ${short(to.trim())}`, `发送 ${amt.trim()} ${tok === "usd" ? "USD₮0" : "OKB"} 到 ${short(to.trim())}`) : t("Send", "发送")} <span className="k">→</span>
      </button>
      <TxLine st={tx.st} done={t("Sent on X Layer.", "已在 X Layer 上发送。")} />
      <p className="wp-note">{t("Sends straight from your connected wallet on X Layer, like any wallet app. Your Fusebox wallets' agents can only pay through their fuses.", "直接从你连接的钱包在 X Layer 上发送，和普通钱包一样。你的 Fusebox 钱包里的智能体只能经过保险丝付款。")}</p>
    </div>
  );
}

/** Every Fusebox wallet this account owns, a tap away. */
function MyFuseboxes({ account, onGo }: { account: Address; onGo?: () => void }) {
  const { t, zh } = useLang();
  const rows = useMyWallets(account);
  return (
    <div className="wp-ws">
      <div className="wp-lbl m"><span>{t("Your Fusebox wallets", "你的 Fusebox 钱包")}</span><span>{rows ? String(rows.length).padStart(2, "0") : "…"}</span></div>
      {!rows ? <div className="wp-w sk"><i className="hx-sk" /></div>
        : !rows.length ? <Link className="wp-w none" href="/app/new" onClick={onGo}><Glyph name="new" size={14} /><span>{t("None yet. Wire one up in three taps", "还没有。三步搭建一个")}</span><span className="k">→</span></Link>
        : rows.slice(0, 3).map((w) => {
          const tpl = templateOf(w.address);
          return (
            <Link key={w.address} className="wp-w" href={`/app/w/${w.address}`} onClick={onGo}>
              <i className={`wp-dot${w.paused ? " red" : ""}`} />
              <span className="wp-wn"><b>{tpl ? (zh ? tpl.nameZh : tpl.name) : short(w.address)}</b><span className="m">{tpl ? `${short(w.address)} · ` : ""}{w.fuses} {t("fuses", "个保险丝")} · {w.decisions} {t("checks", "次检查")}</span></span>
              <span className={`m ${w.paused ? "red" : "lime"}`}>{w.paused ? t("Frozen", "已冻结") : t("Live", "运行中")}</span>
            </Link>
          );
        })}
      {rows && rows.length > 3 && <Link className="wp-all m" href="/app/mine" onClick={onGo}>{t(`All ${rows.length} wallets →`, `全部 ${rows.length} 个钱包 →`)}</Link>}
    </div>
  );
}

/** The connected account: a lime key card (who, OKB for gas, USD₮0, the network), then Send / Receive / Copy / OKLink
 *  like a wallet app, the Fusebox wallets it owns, and Disconnect. `compact` is the desktop account menu's size. */
export default function AccountCard({ compact = false, onGo }: { compact?: boolean; onGo?: () => void }) {
  const { account, walletName, disconnect } = useWallet();
  const { t } = useLang();
  const block = useBlock();
  const [bal, setBal] = useState<{ okb: bigint; usd: bigint } | null>(null);
  const [nonce, setNonce] = useState(0);
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<"send" | "receive" | null>(null);

  useEffect(() => {
    if (!account) return;
    let live = true;
    const pull = () => Promise.all([
      pub.getBalance({ address: account }),
      pub.readContract({ address: USDT0, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
    ]).then(([o, u]) => { if (live) setBal({ okb: o, usd: u }); }).catch(() => {});
    pull(); const id = setInterval(pull, 15_000);
    return () => { live = false; clearInterval(id); };
  }, [account, nonce]);
  useEffect(() => { if (!copied) return; const id = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(id); }, [copied]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  if (!account) return null;
  const copy = () => { navigator.clipboard?.writeText(account); setCopied(true); };
  const toggle = (m: "send" | "receive") => setMode((x) => (x === m ? null : m));
  return (
    <div className={`kc wp${compact ? " kc-sm" : ""}`}>
      <div className="kc-card">
        <div className="kc-top">
          <Plate address={account} size={compact ? 36 : 44} color="var(--lime-ink)" />
          <div className="kc-who"><span className="m">{t("Connected", "已连接")}{walletName ? ` · ${walletName}` : ""}</span><span className="kc-addr">{short(account)}</span></div>
          <button className="kc-copy" onClick={copy} aria-label={copied ? t("Address copied", "地址已复制") : t("Copy address", "复制地址")} title={copied ? t("Copied", "已复制") : t("Copy address", "复制地址")}>
            <Glyph name={copied ? "approve" : "copy"} size={16} />
          </button>
        </div>
        <div className="kc-dots" aria-hidden="true" />
        <div className="kc-bal">
          <div><span className="m">USD₮0</span><span className="kc-num">{bal ? usdFmt(bal.usd) : "…"}</span></div>
          <div><span className="m">{t("OKB · pays gas", "OKB · 支付 gas")}</span><span className="kc-num">{bal ? okbFmt(bal.okb) : "…"}</span></div>
        </div>
        <div className="kc-net m"><span><i className="kc-live" />{compact ? "X Layer 196" : t("X Layer · chain 196", "X Layer · 链 196")}</span><span>{block ? t(`Block ${block.toLocaleString("en-US")}`, `区块 ${block.toLocaleString("en-US")}`) : ""}</span></div>
      </div>

      <div className="wp-acts m" role="group" aria-label={t("Wallet actions", "钱包操作")}>
        <button className={mode === "send" ? "on" : ""} onClick={() => toggle("send")} aria-expanded={mode === "send"}><Glyph name="send" size={16} /><span>{t("Send", "发送")}</span></button>
        <button className={mode === "receive" ? "on" : ""} onClick={() => toggle("receive")} aria-expanded={mode === "receive"}><Glyph name="receive" size={16} /><span>{t("Receive", "收款")}</span></button>
        <button onClick={copy}><Glyph name={copied ? "approve" : "copy"} size={16} /><span>{copied ? t("Copied", "已复制") : t("Copy", "复制")}</span></button>
        <a href={`${OKLINK}/address/${account}`} target="_blank" rel="noreferrer"><Glyph name="ext" size={16} /><span>OKLink</span></a>
      </div>

      {mode === "send" && <SendForm account={account} usd={bal?.usd ?? null} okb={bal?.okb ?? null} onSent={refresh} />}
      {mode === "receive" && (
        <div className="wp-sheet kc-qr">
          <div className="kc-qr-tile"><Qr text={account} label={t(`QR code of your address ${account}`, `你的地址 ${account} 的二维码`)} /></div>
          <div className="wp-rx">
            <p>{t(<>Scan it with OKX Wallet or any wallet app to send <b>OKB</b> for gas or <b>USD₮0</b> on <b>X Layer</b>. Withdrawing from OKX? Pick the X Layer network.</>, <>用 OKX Wallet 或任意钱包扫码，在 <b>X Layer</b> 上转入 <b>OKB</b>（支付 gas）或 <b>USD₮0</b>。从 OKX 提币？请选择 X Layer 网络。</>)}</p>
            <button className="wp-addr m" onClick={copy}>{account}<b>{copied ? t("Copied", "已复制") : t("Copy", "复制")}</b></button>
          </div>
        </div>
      )}

      <MyFuseboxes account={account} onGo={onGo} />

      <div className="wp-foot m">
        <span><i className="kc-live on" />{walletName ?? t("Wallet", "钱包")}</span>
        <button className="wp-out" onClick={disconnect}>{t("Disconnect", "断开连接")}</button>
      </div>
      <span className="sr" aria-live="polite">{copied ? t("Address copied", "地址已复制") : ""}</span>
    </div>
  );
}
