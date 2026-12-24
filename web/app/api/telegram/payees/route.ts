import { cronAuthorized, cronDenied } from "@/lib/cron";
import { watchPayees } from "@/lib/payeeWatch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const BUDGET_MS = 40_000; // checks stop here, leaving time to alert and save inside maxDuration

/**
 * Saved-payee watch: checks the saved payees of every followed wallet on the web again (about once a day each) and
 * alerts the wallet's Telegram followers when one reads flagged or caution. Run hourly by a GitHub workflow.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return cronDenied();
  try {
    const dry = new URL(req.url).searchParams.get("dry") === "1"; // ?dry=1: check, send nothing, list what would alert
    return Response.json(await watchPayees(Date.now() + BUDGET_MS, dry), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("payee watch", (e as Error).message);
    return Response.json({ error: "Couldn't reach X Layer just now." }, { status: 503 });
  }
}
