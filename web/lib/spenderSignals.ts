import type { WebReading, WebStatus } from "./payeeSignals";
import type { Role } from "./callIntent";

/**
 * Spender check, the reading half: what to say about an address someone is about to approve, make an operator, or
 * call. The web part is the payee check's own reading (same Exa search, same plain rules, same cache); this adds what
 * the chain says and what the call asks for, and words it for an approval instead of a payment.
 *
 * Like the payee check it only ever warns. It never calls a spender safe, and it never changes what a fuse decides.
 */
export type SpenderRisk = "unlimited" | "wallet-spender" | "unknown-contract" | "operator-all" | "not-deployed";
export interface SpenderFacts {
  role: Role;
  /** true: code at the address on X Layer; false: a plain wallet; null: couldn't read the chain */
  contract: boolean | null;
  unlimited?: boolean;
  revoke?: boolean;
}
export interface SpenderReading {
  status: WebStatus | "unavailable";
  risks: SpenderRisk[];
  /** the full sentence set, risks included (agents, the API) */
  headline: string;
  /** the headline without the risk sentences (the UI lists those on their own lines) */
  lead: string;
  reason?: string;
}

const NOUN: Record<Role, string> = { spender: "spender", operator: "operator", contract: "contract", recipient: "recipient" };
const DONT: Record<Role, string> = {
  spender: "Don't approve it to spend your tokens",
  operator: "Don't give it control of your collection",
  contract: "Don't call it",
  recipient: "Don't send to it",
};
export const RISK_TEXT: Record<SpenderRisk, string> = {
  unlimited: "The allowance is unlimited: the spender can take every one of these tokens the wallet ever holds, until someone revokes it.",
  "wallet-spender": "On X Layer the spender is a plain wallet, not a contract. Apps take allowances through contracts; an allowance to a personal wallet lets one person move the tokens whenever they like.",
  "unknown-contract": "Drainers deploy a fresh contract for each campaign, so a contract nobody writes about deserves a second look.",
  "operator-all": "Approval for all hands over every item in the collection, including ones the wallet receives later.",
  "not-deployed": "There's no contract at this address on X Layer, so a call to it does nothing a contract would do.",
};

/** Read one subject. `web` is the payee check's reading of the same address, or null when it couldn't run. */
export function readSpender(web: (WebReading & { available?: true }) | null, f: SpenderFacts): SpenderReading {
  if (f.revoke) { const t = `This takes the ${NOUN[f.role]}'s permission away. Revoking needs no web check.`; return { status: web?.status ?? "unavailable", risks: [], headline: t, lead: t }; }
  const risks: SpenderRisk[] = [];
  if (f.unlimited) risks.push("unlimited");
  if (f.role === "operator") risks.push("operator-all");
  if ((f.role === "spender" || f.role === "operator") && f.contract === false) risks.push("wallet-spender");
  if (f.role === "contract" && f.contract === false) risks.push("not-deployed");
  if ((f.role === "spender" || f.role === "operator" || f.role === "contract") && f.contract === true && web?.status === "unknown") risks.push("unknown-contract");
  const noun = f.contract === true ? "contract" : f.contract === false ? "wallet" : "address";
  const pages = (k: number, verb: [string, string]) => `${k} page${k === 1 ? "" : "s"} ${k === 1 ? verb[0] : verb[1]}`;
  let status: SpenderReading["status"], lead: string, reason: string | undefined;
  if (!web) { status = "unavailable"; lead = risks.length ? "The web check isn't available right now, so this is only what the chain says." : "The web check isn't available right now. Nothing changes: decide on what you know."; }
  else if (web.status === "flagged") { status = "flagged"; reason = web.reason ?? "pages report this address in scams."; lead = `Flagged: ${reason} ${DONT[f.role]} unless you know exactly why.`; }
  else if (web.status === "named") { status = "named"; lead = `${web.label!.source} calls this ${noun} "${web.label!.name}". A name isn't a guarantee: check it's the ${f.role === "contract" ? "contract" : "app"} you meant to use.${web.reports ? ` It also appears on ${pages(web.reports, ["about scams", "about scams"])}; open them to see in what role.` : ""}`; }
  else if (web.status === "caution") { status = "caution"; lead = `${pages(web.reports, ["names", "name"])} this ${noun} next to scam words. Open them before you approve: a page can name the drainer, the victim, or the real contract next to a fake.`; }
  else if (web.status === "seen") { status = "seen"; lead = `${pages(web.pages, ["mentions", "mention"])} this ${noun} and none report it. That isn't proof it's what it claims to be.`; }
  else { status = "unknown"; lead = risks.includes("unknown-contract") ? "No web page mentions this contract." : `No web page mentions this ${noun}.${risks.length ? "" : " That's normal for a new address, and for a new scam too."}`; }
  const headline = [lead, ...risks.map((r) => RISK_TEXT[r])].join(" ");
  return { status, risks, headline, lead, ...(reason ? { reason } : {}) };
}
