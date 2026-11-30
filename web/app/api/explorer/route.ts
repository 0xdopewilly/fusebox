import { getExplorer } from "@/lib/explorer";

export const dynamic = "force-dynamic";
// a cold start may need to catch up on blocks since the last visit; finished windows are cached for everyone after
export const maxDuration = 60;

export async function GET() {
  try {
    return Response.json(await getExplorer(), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("explorer", (e as Error).message);
    return Response.json({ error: "chain unreachable" }, { status: 503 });
  }
}
