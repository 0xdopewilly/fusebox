import { founders, SLOTS } from "@/lib/founders";

export const dynamic = "force-dynamic";

/** The Founding Wallets wall: the first ten wallets owned outside the team, read from X Layer. */
export async function GET() {
  try {
    return Response.json({ slots: SLOTS, founders: await founders() }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (e) {
    console.error("founders", (e as Error).message);
    return Response.json({ error: "Couldn't reach X Layer just now." }, { status: 503 });
  }
}
