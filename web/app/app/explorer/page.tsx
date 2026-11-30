import type { Metadata } from "next";
import ExplorerView from "@/components/app/ExplorerView";

export const metadata: Metadata = {
  title: "Explorer · Fusebox",
  description: "Every payment any Fusebox wallet's AI agent has asked for on X Layer, paid or stopped: the bits each TapeOut circuit was given, what it answered, and a one-click re-run on TapeOut's processor.",
};

// the view loads /api/explorer itself: one shared, warm cache for every visitor (a page and a route don't share module state)
export default function ExplorerPage() {
  return <ExplorerView initial={null} />;
}
