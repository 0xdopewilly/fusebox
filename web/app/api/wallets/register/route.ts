import { getAddress, isAddress, isHash, type Address, type Hash } from "viem";
import { client, DEPLOYMENT } from "@/lib/chain";
import { fuseboxWalletAbi } from "@/lib/abi";
import { knownWallets, versionOf } from "@/lib/founders";
import { tsState } from "@/lib/tapesend";
import { announceNewWallet } from "@/lib/telegram";
import index from "@/lib/deployments/mainnet-index.json";

export const dynamic = "force-dynamic";

/**
 * The setup wizard calls this the moment a wallet is made, so Fusebox knows it at once: alerts, the TapeSend sweep, the
 * status page and the Founding Wallets wall, without waiting for the next sweep. Anyone may call it; only a wallet a
 * Fusebox factory made (isWallet) is added, and adding one twice changes nothing.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { wallet?: string; tx?: string };
  if (!body.wallet || !isAddress(body.wallet)) return Response.json({ error: "Send a wallet address." }, { status: 400 });
  const wallet = getAddress(body.wallet);
  try {
    const v = await versionOf(wallet);
    if (!v) return Response.json({ error: "That isn't a Fusebox wallet." }, { status: 404 });
    const owner = (await client.readContract({ address: wallet, abi: fuseboxWalletAbi, functionName: "owner" })) as Address;
    const known = await knownWallets();
    const fresh = !known.includes(wallet.toLowerCase());
    if (fresh) {
      const st = await tsState.get().catch(() => null);
      const base = st?.wallets ?? [DEPLOYMENT.atlas, ...((index as { wallets?: string[] }).wallets ?? [])];
      const block = st?.block ?? Number(await client.getBlockNumber()) - 600;
      await tsState.set(block, [...new Set([...base.map((w) => w.toLowerCase()), wallet.toLowerCase()])]);
      await announceNewWallet({ wallet, owner, tx: body.tx && isHash(body.tx) ? (body.tx as Hash) : undefined, version: v.tag }).catch((e) => console.error("new wallet tg", (e as Error).message));
    }
    return Response.json({ wallet, owner, version: v.tag, fresh }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("register wallet", (e as Error).message);
    return Response.json({ error: "Couldn't reach X Layer just now." }, { status: 503 });
  }
}
