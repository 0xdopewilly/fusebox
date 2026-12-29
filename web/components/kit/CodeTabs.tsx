"use client";
import { useEffect, useRef, useState } from "react";
import { Segmented } from "./Morph";

/**
 * Code tabs with a copy button that survives spam clicks (after @dimicx on Kites Motion): the two-squares icon shrinks
 * and blurs out while a tick draws itself in 200 ms, a "Copied" tip fades in above, and 1.5 s after the LAST click it
 * turns back. The timeout lives in a ref and is cleared on every click, so rapid clicks never flicker. The active tab
 * is the morphing lime pill from the Morph kit.
 */
export default function CodeTabs({ tabs, label, copied = "Copied", copy = "Copy" }: { tabs: { key: string; label: string; code: string }[]; label: string; copied?: string; copy?: string }) {
  const [tab, setTab] = useState(tabs[0]?.key ?? "");
  const [ok, setOk] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const cur = tabs.find((x) => x.key === tab) ?? tabs[0];
  const doCopy = () => {
    navigator.clipboard?.writeText(cur.code).catch(() => {});
    setOk(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOk(false), 1500);
  };
  return (
    <div className="ct">
      <div className="ct-head">
        <Segmented<string> value={tab} label={label} role="group" onChange={setTab} options={tabs.map((x) => ({ value: x.key, label: x.label }))} />
        <button type="button" className={`ct-copy${ok ? " ok" : ""}`} onClick={doCopy} aria-label={ok ? copied : copy}>
          <span className="ct-tip" aria-hidden="true">{copied}</span>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <g className="ct-sq"><rect x="6.5" y="6.5" width="9" height="9" /><path d="M4 13V4.5h8.5" /></g>
            <path className="ct-tick" d="M4.5 10.5l3.6 3.6 7.4-8" pathLength={1} />
          </svg>
        </button>
      </div>
      <pre className="ct-pre" tabIndex={0} aria-label={cur.label}><code>{cur.code}</code></pre>
    </div>
  );
}
