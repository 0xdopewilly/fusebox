/**
 * Buttons. The label rolls up letter by letter on hover (after @MengTo's infrastructure page on Kites Motion), and on
 * the solid and outline kinds a short piece of current runs round the edge while the pointer is on it: the one idea the
 * whole site uses, current moving only where something is allowed through.
 */
type Kind = "solid" | "line" | "text";
export function Roll({ text }: { text: string }) {
  return (
    <span className="h-roll" aria-hidden="true">
      {Array.from(text).map((c, i) => (
        <span className="h-rc" key={i} style={{ ["--i" as string]: i }}>
          <span>{c === " " ? "\u00a0" : c}</span>
          <span>{c === " " ? "\u00a0" : c}</span>
        </span>
      ))}
    </span>
  );
}
export default function Btn({ href, label, kind = "solid", ext, arrow = "→", title, onClick }: { href?: string; label: string; kind?: Kind; ext?: boolean; arrow?: string; title?: string; onClick?: (e: React.MouseEvent<HTMLElement>) => void }) {
  const inner = (
    <>
      {kind !== "text" && (
        <svg className="h-run" aria-hidden="true"><rect x=".5" y=".5" pathLength={100} /></svg>
      )}
      <Roll text={label} />
      <span className="sr">{label}</span>
      {arrow && <span className="h-arr" aria-hidden="true">{arrow}</span>}
    </>
  );
  const cls = `h-btn ${kind}`;
  if (!href) return <button className={cls} onClick={onClick} title={title} type="button">{inner}</button>;
  return <a className={cls} href={href} title={title} {...(ext ? { target: "_blank", rel: "noreferrer" } : {})}>{inner}</a>;
}
