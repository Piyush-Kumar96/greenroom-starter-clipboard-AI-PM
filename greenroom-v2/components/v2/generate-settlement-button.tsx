"use client";

/**
 * Inline "Generate settlement" button — materializes the 3 sign-off slots
 * and flips the deal status to settlement_drafted. Called from the settle
 * page when no signoffs exist yet.
 */

import { useTransition } from "react";
import { Loader2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { generateSettlement } from "@/lib/v2Actions";

export function GenerateSettlementButton({ showId }: { showId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() =>
        start(async () => {
          await generateSettlement({ showId });
          router.refresh();
        })
      }
      disabled={pending}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium ring-1 ring-inset bg-brand-700 text-white ring-brand-700 hover:bg-brand-800 disabled:opacity-50 transition-colors"
    >
      {pending ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <Wand2 className="h-3 w-3" />
      )}
      Generate sign-off slots
    </button>
  );
}
