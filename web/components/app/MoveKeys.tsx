"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

/**
 * Fusebox moved from fusebox-xlayer.vercel.app to usefusebox.com. Browser storage belongs to one address, so agent
 * keys and the list of wallets made in a browser stayed on the old one. This opens the old address's /move-out in
 * a small window, which posts that browser's Fusebox data back here; only a message from the old address is
 * accepted, and nothing already saved here is overwritten. It all stays on this device.
 */
const OLD = "https://fusebox-xlayer.vercel.app";
const DONE = "fusebox:moved";

type Entry = [string, string];
function merge(entries: Entry[]) {
  let keys = 0, wallets = 0;
  for (const e of entries) {
    if (!Array.isArray(e) || typeof e[0] !== "string" || typeof e[1] !== "string") continue;
    const [k, v] = e;
    if (!k.startsWith("fusebox:") || k === DONE) continue;
    if (k === "fusebox:mine") {
      try {
        const here = JSON.parse(localStorage.getItem(k) || "[]") as { address?: string }[];
        const seen = new Set(here.map((w) => w.address?.toLowerCase()));
        const add = (JSON.parse(v) as { address?: string }[]).filter((w) => w?.address && !seen.has(w.address.toLowerCase()));
        if (add.length) localStorage.setItem(k, JSON.stringify([...here, ...add]));
        wallets += add.length;
      } catch { /* a broken list is skipped */ }
      continue;
    }
    if (localStorage.getItem(k) !== null) continue;
    localStorage.setItem(k, v);
    if (/^fusebox:agent:0x[0-9a-f]{40}$/.test(k)) keys++;
  }
  return { keys, wallets };
}

export default function MoveKeys({ inline = false }: { inline?: boolean }) {
  const { t } = useLang();
  const [show, setShow] = useState(false);
  const [state, setState] = useState<"idle" | "waiting" | "blocked" | { keys: number; wallets: number }>("idle");
  useEffect(() => {
    const here = location.host === "usefusebox.com" || location.host === "www.usefusebox.com";
    try { setShow(here && !localStorage.getItem(DONE)); } catch { setShow(false); }
  }, []);
  useEffect(() => {
    if (state !== "waiting") return;
    const on = (e: MessageEvent) => {
      if (e.origin !== OLD || e.data?.type !== "fusebox:move" || !Array.isArray(e.data.entries)) return;
      const r = merge(e.data.entries as Entry[]);
      try { localStorage.setItem(DONE, String(Date.now())); } catch {}
      setState(r);
      if (r.keys || r.wallets) setTimeout(() => location.reload(), 1800);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [state]);
  if (!show) return null;

  const bring = () => {
    const w = window.open(`${OLD}/move-out`, "fusebox-move", "popup,width=460,height=320");
    setState(w ? "waiting" : "blocked");
  };
  const dismiss = () => { try { localStorage.setItem(DONE, "dismissed"); } catch {} setShow(false); };
  const done = typeof state === "object" ? state : null;
  const say = done
    ? (done.keys || done.wallets
      ? t(`Brought over ${done.keys} agent key${done.keys === 1 ? "" : "s"} and ${done.wallets} wallet${done.wallets === 1 ? "" : "s"}. Reloading…`, `已带回 ${done.keys} 个智能体密钥和 ${done.wallets} 个钱包。正在刷新…`)
      : t("Nothing to bring over: that browser had no Fusebox data on the old address.", "没有可带回的数据：这个浏览器在旧地址上没有 Fusebox 数据。"))
    : state === "blocked"
      ? t("Your browser blocked the small window. Allow pop-ups for this site and try again.", "浏览器拦截了小窗口。请允许本站弹出窗口后重试。")
      : state === "waiting"
        ? t("Waiting for the old address…", "正在等待旧地址…")
        : t("Used Fusebox at fusebox-xlayer.vercel.app? Agent keys made there stay with that address. Bring them over in one tap; they never leave this device.", "以前在 fusebox-xlayer.vercel.app 用过 Fusebox？在那里生成的智能体密钥留在旧地址。一键带过来；它们不会离开这台设备。");

  return (
    <div className={inline ? "mv mv-inline" : "mv"} role="status">
      <span className="mv-tag m">{t("New address", "新地址")}</span>
      <p>{say}</p>
      {!done && state !== "waiting" && (
        <span className="mv-acts">
          <button className="btn lime" onClick={bring}>{t("Bring them over", "带过来")}</button>
          <button className="mv-x m" onClick={dismiss}>{t("Not needed", "不需要")}</button>
        </span>
      )}
    </div>
  );
}
