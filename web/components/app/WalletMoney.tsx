"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { encodeFunctionData, erc20Abi, formatUnits, getAddress, isAddress, parseUnits, type Address, type Hash } from "viem";
import { fuseboxWalletAbi } from "@/lib/abi";
import { DEP, pub } from "@/lib/client-chain";
import type { Atlas } from "@/lib/atlas";
import { OKLINK, short } from "@/lib/hooks";
import { useLang } from "@/lib/i18n";
import { span } from "@/lib/timelock";
import { txError } from "@/lib/txError";
import { errZh } from "@/lib/errZh";
import { useWallet } from "./WalletProvider";
import { viaTimelock } from "./OwnerConsole";
import { Glyph } from "./Pixel";
import Qr from "./Qr";

/* Send and receive on a Fusebox wallet, like any wallet app. Receive: the address as a QR code, plus a quick transfer
   from the connected wallet. Send (the owner only): OKB or USD₮0 straight out of the wallet through `execute`, queued
   when a timelock owns it. The agent never uses these: it can only pay through the fuses. */

const USDT0 = DEP.usdt0 as Address;
type Token = "usd" | "okb";
const DEC: Record<Token, number> = { usd: 6, okb: 18 };
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const amountOk = (s: string, d: number) => new RegExp(`^\\d+(\\.\\d{1,${d}})?$`).test(s.trim()) && Number(s) > 0;
const show = (v: bigint | null, t: Token) => (v === null ? "…" : Number(formatUnits(v, DEC[t])).toFixed(t === "usd" ? 4 : 6));

/** A wallet's OKB, refreshed every 15 seconds. */
export function useOkb(address: Address | null | undefined, refresh?: unknown) {
  const [v, setV] = useState<bigint | null>(null);
  useEffect(() => {
    if (!address) return;
    let live = true;
    const pull = () => pub.getBalance({ address }).then((b) => live && setV(b)).catch(() => {});
    pull(); const id = setInterval(pull, 15_000);
    return () => { live = false; clearInterval(id); };
  }, [address, refresh]);
  return v;
}

/** Signing, then confirming on X Layer, then done: one line under the button, in plain words. */
export function useTx() {
  const { zh } = useLang();
  const [st, setSt] = useState<{ phase: "idle" | "sign" | "wait" | "done" | "err"; msg?: string; hash?: Hash }>({ phase: "idle" });
  const run = useCallback(async (go: () => Promise<Hash>) => {
    setSt({ phase: "sign" });
    try {
      const hash = await go();
      setSt({ phase: "wait", hash });
      const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
      setSt(r.status === "success" ? { phase: "done", hash } : { phase: "err", hash, msg: zh ? "交易在 X Layer 上回滚了。" : "The transaction reverted on X Layer." });
    } catch (e) { const m = txError(e); setSt({ phase: "err", msg: zh ? errZh(m) : m }); }
  }, [zh]);
  return { st, run, reset: () => setSt({ phase: "idle" }) };
}

export function TxLine({ st, done }: { st: ReturnType<typeof useTx>["st"]; done: string }) {
  const { t } = useLang();
  if (st.phase === "idle") return null;
  const link = st.hash ? <a href={`${OKLINK}/tx/${st.hash}`} target="_blank" rel="noreferrer">{t("View on OKLink", "在 OKLink 查看")} ↗</a> : null;
  return (
    <div className={`mny-st m${st.phase === "err" ? " bad" : st.phase === "done" ? " ok" : ""}`} role="status" aria-live="polite">
      {st.phase === "sign" && <><span className="live" />{t("Confirm it in your wallet…", "请在钱包中确认…")}</>}
      {st.phase === "wait" && <><span className="live" />{t("Sent. Confirming on X Layer…", "已发送，正在 X Layer 上确认…")} {link}</>}
      {st.phase === "done" && <><Glyph name="approve" size={14} />{done} {link}</>}
      {st.phase === "err" && <>{st.msg} {link}</>}
    </div>
  );
}

export function TokenSeg({ value, onChange, usd, okb }: { value: Token; onChange: (t: Token) => void; usd: bigint | null; okb: bigint | null }) {
  const { t } = useLang();
  return (
    <div className="mny-seg m" role="radiogroup" aria-label={t("Token", "代币")}>
      {(["usd", "okb"] as const).map((k) => (
        <button key={k} role="radio" aria-checked={value === k} className={value === k ? "on" : ""} onClick={() => onChange(k)}>
          <b>{k === "usd" ? "USD₮0" : "OKB"}</b><span>{show(k === "usd" ? usd : okb, k)}</span>
        </button>
      ))}
    </div>
  );
}

/** The modal frame: a centred card on desktop, a bottom sheet on phones. Escape or a tap outside closes it. */
function Frame({ mobile, label, top, title, onClose, children }: { mobile: boolean; label: string; top: React.ReactNode; title: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useLang();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    document.documentElement.classList.add("panel-open");
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); document.documentElement.classList.remove("panel-open"); };
  }, [onClose]);
  return (
    <div className="pair-shade" onClick={onClose}>
      <div className={`pair mny${mobile ? " mob" : ""}`} ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <div className="pair-top m">{top}<button className="mny-x" onClick={onClose} aria-label={t("Close", "关闭")}>{t("Close", "关闭")} ✕</button></div>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Receive: the address as a QR code and in full, what to send and on which network, and (for a Fusebox wallet) a
 *  transfer in from the connected wallet. */
export function ReceiveSheet({ address, mobile, onClose, fusebox, usd, okb }: { address: Address; mobile: boolean; onClose: () => void; fusebox?: boolean; usd?: bigint | null; okb?: bigint | null }) {
  const { t } = useLang();
  const { account, send, write } = useWallet();
  const [copied, setCopied] = useState(false);
  const [tok, setTok] = useState<Token>("usd");
  const [amt, setAmt] = useState("");
  const { st, run } = useTx();
  const mine = same(account, address);
  const [have, setHave] = useState<{ usd: bigint; okb: bigint } | null>(null);
  useEffect(() => {
    if (!account || mine) return;
    Promise.all([pub.readContract({ address: USDT0, abi: erc20Abi, functionName: "balanceOf", args: [account] }), pub.getBalance({ address: account })])
      .then(([u, o]) => setHave({ usd: u, okb: o })).catch(() => {});
  }, [account, mine, st.phase]);
  const copy = () => { navigator.clipboard?.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1600); };
  const ok = amountOk(amt, DEC[tok]);
  const units = ok ? parseUnits(amt.trim(), DEC[tok]) : 0n;
  const over = ok && have !== null && units > (tok === "usd" ? have.usd : have.okb);
  const go = () => run(() => (tok === "okb" ? send(address, units) : write({ address: USDT0, abi: erc20Abi, functionName: "transfer", args: [address, units] })));
  return (
    <Frame mobile={mobile} onClose={onClose} label={t("Receive", "收款")}
      top={<><span className="lime">{t("Receive", "收款")}</span><span className="mute">{t("X Layer · chain 196", "X Layer · 链 196")}</span></>}
      title={fusebox ? t("Fund this wallet", "给这个钱包充值") : t("Your address", "你的地址")}>
      <div className="pair-tile mny-tile"><Qr text={address} label={t(`QR code of the address ${address}`, `地址 ${address} 的二维码`)} /></div>
      <button className="mny-addr m" onClick={copy} aria-label={copied ? t("Address copied", "地址已复制") : t("Copy the address", "复制地址")}>
        <span>{address}</span><b>{copied ? t("Copied ✓", "已复制 ✓") : t("Copy", "复制")}</b>
      </button>
      <p className="pair-p">{fusebox
        ? t(<>Send <b>USD₮0</b> (what the agent pays with) or <b>OKB</b> to this address on <b>X Layer</b>. Withdrawing from OKX? Pick the <b>X Layer</b> network. Anything sent on another network won&apos;t arrive here.</>,
          <>在 <b>X Layer</b> 上向这个地址发送 <b>USD₮0</b>（智能体用它付款）或 <b>OKB</b>。从 OKX 提币？请选择 <b>X Layer</b> 网络。通过其他网络发送的资产不会到账。</>)
        : t(<>Scan it with OKX Wallet or any wallet app to send you <b>OKB</b> (for gas) or <b>USD₮0</b> on <b>X Layer</b>. Withdrawing from OKX? Pick the <b>X Layer</b> network.</>,
          <>用 OKX Wallet 或任意钱包扫码，在 <b>X Layer</b> 上给你转 <b>OKB</b>（支付 gas）或 <b>USD₮0</b>。从 OKX 提币？请选择 <b>X Layer</b> 网络。</>)}</p>
      {fusebox && usd !== undefined && <div className="mny-bal m"><span className="mute">{t("In this wallet", "钱包余额")}</span><span><b>{show(usd ?? null, "usd")}</b> USD₮0 · <b>{show(okb ?? null, "okb")}</b> OKB</span></div>}
      {fusebox && account && !mine && (
        <div className="mny-in">
          <div className="mny-lab m">{t(`Or send from your wallet · ${short(account)}`, `或从你的钱包发送 · ${short(account)}`)}</div>
          <TokenSeg value={tok} onChange={(k) => { setTok(k); setAmt(""); }} usd={have?.usd ?? null} okb={have?.okb ?? null} />
          <div className="mny-row">
            <input aria-label={t("Amount to send to this wallet", "要发送到这个钱包的金额")} value={amt} onChange={(e) => setAmt(e.target.value)} placeholder={tok === "usd" ? "0.00 USD₮0" : "0.000 OKB"} inputMode="decimal" />
            <button className="btn lime" disabled={!ok || over || st.phase === "sign" || st.phase === "wait"} onClick={go}>{t("Send", "发送")} <span className="k">→</span></button>
          </div>
          {over && <div className="mny-st m bad">{t("That's more than your wallet holds.", "超出了你钱包的余额。")}</div>}
          <TxLine st={st} done={t(`Sent ${amt} ${tok === "usd" ? "USD₮0" : "OKB"} to this wallet.`, `已向这个钱包发送 ${amt} ${tok === "usd" ? "USD₮0" : "OKB"}。`)} />
        </div>
      )}
      {fusebox && !account && <p className="mny-note m mute">{t("Connect a wallet (top right) to send from it here, or scan the code with your phone.", "连接钱包（右上角）即可在这里直接发送，或用手机扫码。")}</p>}
    </Frame>
  );
}

/** Camera QR scanning where the browser has a barcode detector (Chrome on Android, Safari on macOS); hidden elsewhere. */
export function Scanner({ onFound, onClose }: { onFound: (a: Address) => void; onClose: () => void }) {
  const { t } = useLang();
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null, timer = 0, live = true;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!live || !video.current) return;
        video.current.srcObject = stream; await video.current.play();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const det = new (window as any).BarcodeDetector({ formats: ["qr_code"] });
        const tick = async () => {
          if (!live || !video.current) return;
          try {
            const codes: { rawValue: string }[] = await det.detect(video.current);
            const hit = codes.map((c) => c.rawValue.match(/0x[0-9a-fA-F]{40}/)?.[0]).find(Boolean);
            if (hit) { onFound(getAddress(hit)); return; }
          } catch { /* a frame that couldn't be read */ }
          timer = window.setTimeout(tick, 250);
        };
        tick();
      } catch { setErr(t("The camera isn't available. Paste the address instead.", "无法使用摄像头。请改为粘贴地址。")); }
    })();
    return () => { live = false; clearTimeout(timer); stream?.getTracks().forEach((x) => x.stop()); };
  }, [onFound, t]);
  return (
    <div className="mny-scan">
      {err ? <p className="mny-st m bad">{err}</p> : <video ref={video} muted playsInline aria-label={t("Camera, looking for a QR code", "摄像头，正在识别二维码")} />}
      <button className="btn" onClick={onClose}>{t("Stop scanning", "停止扫描")}</button>
    </div>
  );
}

/** Send (the owner): OKB or USD₮0 out of the wallet to any address, directly, outside the fuses. */
export function SendSheet({ a, mobile, onClose, okb }: { a: Atlas; mobile: boolean; onClose: () => void; okb: bigint | null }) {
  const { t, zh } = useLang();
  const { account, write } = useWallet();
  const tl = a.timelock;
  const [tok, setTok] = useState<Token>("usd");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [scan, setScan] = useState(false);
  const canScan = typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;
  const { st, run } = useTx();
  const usd = parseUnits(a.balance, 6);
  const bal = tok === "usd" ? usd : okb;
  const ok = amountOk(amt, DEC[tok]);
  const units = ok ? parseUnits(amt.trim(), DEC[tok]) : 0n;
  const over = ok && bal !== null && units > bal;
  const toOk = isAddress(to.trim()) && !same(to.trim(), a.wallet);
  const routed = tl ? viaTimelock(write, tl.address, a.wallet) : write;
  const W = { address: a.wallet, abi: fuseboxWalletAbi } as const;
  const found = useCallback((x: Address) => { setTo(x); setScan(false); }, []);
  const go = () => {
    const dest = getAddress(to.trim());
    run(() => routed(tok === "okb"
      ? { ...W, functionName: "execute", args: [dest, units, "0x"] }
      : { ...W, functionName: "execute", args: [USDT0, 0n, encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [dest, units] })] }));
  };
  const name = tok === "usd" ? "USD₮0" : "OKB";
  return (
    <Frame mobile={mobile} onClose={onClose} label={t("Send", "发送")}
      top={<><span className="lime">{t("Send · owner", "发送 · 所有者")}</span><span className="mute">{short(a.wallet)}</span></>}
      title={t("Send from this wallet", "从这个钱包发送")}>
      <TokenSeg value={tok} onChange={(k) => { setTok(k); setAmt(""); }} usd={usd} okb={okb} />
      <label className="mny-lab m" htmlFor="mny-to">{t("To", "收款地址")}</label>
      <div className="mny-row">
        <input id="mny-to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" />
        {account && <button className="btn" onClick={() => setTo(account)}>{t("Me", "我自己")}</button>}
        {canScan && <button className="btn" onClick={() => setScan((s) => !s)} aria-label={t("Scan a QR code", "扫描二维码")}><Glyph name="qr" size={16} /></button>}
      </div>
      {scan && <Scanner onFound={found} onClose={() => setScan(false)} />}
      {to.trim() && !toOk && <div className="mny-st m bad">{same(to.trim(), a.wallet) ? t("That's this wallet's own address.", "这是这个钱包自己的地址。") : t("That isn't an X Layer address (0x and 40 characters).", "这不是有效的 X Layer 地址（0x 加 40 个字符）。")}</div>}
      <label className="mny-lab m" htmlFor="mny-amt">{t("Amount", "金额")}</label>
      <div className="mny-row">
        <input id="mny-amt" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder={`0.00 ${name}`} inputMode="decimal" />
        <button className="btn" disabled={!bal} onClick={() => bal && setAmt(formatUnits(bal, DEC[tok]))}>{t("Max", "全部")}</button>
      </div>
      {over && <div className="mny-st m bad">{t("More than the wallet holds.", "超出了钱包余额。")}</div>}
      <p className="mny-note m mute">{tl
        ? t(`A timelock owns this wallet, so the send is queued: it can run after ${span(tl.delay)}, from the timelock card on this page, and the guardian can cancel it.`, `这个钱包由时间锁持有，所以这笔发送会进入队列：${span(tl.delay, true)}后可在本页的时间锁卡片中执行，守护人可以取消。`)
        : t("As the owner you send directly, outside the fuses. Your agent can only pay through them.", "作为所有者，你可以直接发送，不经过保险丝。智能体只能通过保险丝付款。")}</p>
      <button className="btn lime mny-go" disabled={!toOk || !ok || over || st.phase === "sign" || st.phase === "wait"} onClick={go}>
        {ok && toOk ? (zh ? `${tl ? "排队发送" : "发送"} ${amt} ${name} 给 ${short(to.trim())}` : `${tl ? "Queue" : "Send"} ${amt} ${name} to ${short(to.trim())}`) : t("Send", "发送")} <span className="k">→</span>
      </button>
      <TxLine st={st} done={tl ? t("Queued. It waits in public on this page until it can run.", "已排队。它会在本页公开等待，直到可以执行。") : t(`Sent ${amt} ${name}.`, `已发送 ${amt} ${name}。`)} />
    </Frame>
  );
}

/** The wallet page's money buttons: Receive for everyone, Send for the owner. */
export function useMoney(a: Atlas | null) {
  const { account } = useWallet();
  const okb = useOkb(a?.wallet, a?.block);
  const [open, setOpen] = useState<"receive" | "send" | null>(null);
  const owner = !!a && !!account && (same(account, a.owner) || same(account, a.timelock?.owner));
  const close = useCallback(() => setOpen(null), []);
  const sheet = (mobile: boolean) => !a ? null : open === "receive"
    ? <ReceiveSheet address={a.wallet} mobile={mobile} onClose={close} fusebox usd={parseUnits(a.balance, 6)} okb={okb} />
    : open === "send" && owner ? <SendSheet a={a} mobile={mobile} onClose={close} okb={okb} /> : null;
  return { okb, owner, open: setOpen, sheet };
}
