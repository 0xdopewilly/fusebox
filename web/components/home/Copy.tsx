"use client";
import { useRef, useState } from "react";
import { useLang } from "@/lib/i18n";

/** A command with a copy button that survives spam clicks: every click restarts the "copied" timer instead of
 *  queueing (after @dimicx's copy button on Kites Motion). The icon swaps to a tick in place. */
export default function Copy({ cmd }: { cmd: string }) {
  const { t } = useLang();
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const copy = () => {
    navigator.clipboard?.writeText(cmd).catch(() => {});
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1400);
  };
  return (
    <div className={`h-copy${done ? " done" : ""}`}>
      <code><span aria-hidden="true">$ </span>{cmd}</code>
      <button type="button" onClick={copy} aria-label={done ? t("Copied", "已复制") : t(`Copy: ${cmd}`, `复制：${cmd}`)}>
        <svg viewBox="0 0 16 16" aria-hidden="true" className="i-copy"><rect x="5" y="5" width="8" height="8" /><path d="M3 10.5V3h7.5" /></svg>
        <svg viewBox="0 0 16 16" aria-hidden="true" className="i-tick"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
      </button>
      <span className="sr" aria-live="polite">{done ? t("Copied", "已复制") : ""}</span>
    </div>
  );
}
