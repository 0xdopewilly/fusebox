import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DecisionView from "@/components/app/DecisionView";

type Props = { params: Promise<{ hash: string }> };
const valid = (h: string) => /^0x[0-9a-fA-F]{64}$/.test(h);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hash } = await params;
  const title = `Decision ${hash.slice(0, 10)}… · Fusebox explorer`;
  const description = "One Fusebox payment decision on X Layer: what each TapeOut circuit was told, what it answered, re-run live on TapeOut's processor.";
  return { title, description, openGraph: { title, description }, twitter: { title, description } };
}

export default async function DecisionPage({ params }: Props) {
  const { hash } = await params;
  if (!valid(hash)) notFound();
  return <DecisionView tx={hash.toLowerCase()} />;
}
