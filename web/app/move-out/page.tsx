"use client";
import { useEffect, useState } from "react";

/**
 * Runs on the old address (fusebox-xlayer.vercel.app), in a small window that usefusebox.com opens. Browser storage
 * belongs to one address, so agent keys and the list of wallets made in this browser stay behind when the site
 * moves. This page hands them to the window that opened it, and the browser only delivers them if that window is
 * on https://usefusebox.com. Nothing goes through a server; it all stays on this device.
 */
const OLD_HOST = "fusebox-xlayer.vercel.app";
const NEW = "https://usefusebox.com";

export default function MoveOut() {
  const [state, setState] = useState<"working" | "sent" | "nothing" | "no-opener" | "wrong-host">("working");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (location.host !== OLD_HOST) { setState("wrong-host"); return; }
    if (!window.opener) { setState("no-opener"); return; }
    const entries: [string, string][] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const v = k && localStorage.getItem(k);
      if (k && v !== null && v !== undefined && k.startsWith("fusebox:")) entries.push([k, v]);
    }
    (window.opener as Window).postMessage({ type: "fusebox:move", v: 1, entries }, NEW);
    setN(entries.filter(([k]) => /^fusebox:agent:0x/.test(k)).length);
    setState(entries.length ? "sent" : "nothing");
    const id = setTimeout(() => window.close(), 1600);
    return () => clearTimeout(id);
  }, []);
  const msg = {
    working: "Moving…",
    sent: `Sent to usefusebox.com${n ? ` (${n} agent key${n === 1 ? "" : "s"})` : ""}. This window closes by itself.`,
    nothing: "Nothing to bring over: this browser has no Fusebox data on the old address.",
    "no-opener": "Open this from usefusebox.com: Home, then \u201cBring them over\u201d.",
    "wrong-host": "This page only works on the old address.",
  }[state];
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#000", color: "#f2f2ee", font: "400 15px/1.5 var(--sans, system-ui)", padding: 24, textAlign: "center" }}>
      <div>
        <p style={{ font: "500 11px/1 var(--mono, monospace)", letterSpacing: "0.16em", textTransform: "uppercase", color: "#bbfe2f", margin: "0 0 14px" }}>Fusebox is now usefusebox.com</p>
        <p style={{ margin: 0 }}>{msg}</p>
      </div>
    </main>
  );
}
