"use client";

import { useTransition } from "react";
import { Check, AlertTriangle, Loader2 } from "lucide-react";
import { recordLineAgreement } from "@/lib/v2Actions";

type Party = "tm" | "agent" | "mariana";

export function LineChip({
  showId,
  lineKey,
  amount,
  party,
  existingAction,
  at,
}: {
  showId: string;
  lineKey: string;
  amount: number;
  party: Party;
  existingAction: "agreed" | "disputed" | null;
  at: Date | null;
}) {
  const [pending, startTransition] = useTransition();

  if (existingAction === "agreed") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium ring-1 ring-inset bg-brand-50 text-brand-800 ring-brand-200/80">
        <Check className="h-2.5 w-2.5" /> {labelFor(party)} agreed{" "}
        {at ? formatTime(at) : ""}
      </span>
    );
  }
  if (existingAction === "disputed") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium ring-1 ring-inset bg-rose-50 text-rose-800 ring-rose-200/80">
        <AlertTriangle className="h-2.5 w-2.5" /> {labelFor(party)} disputed{" "}
        {at ? formatTime(at) : ""}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            await recordLineAgreement({
              showId,
              lineKey,
              party,
              action: "agreed",
              amount,
            });
          })
        }
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium ring-1 ring-inset bg-white text-ink-700 ring-ink-200/80 hover:bg-brand-50 hover:text-brand-800 hover:ring-brand-200/80 transition-colors disabled:opacity-50"
      >
        {pending ? (
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
        ) : (
          <Check className="h-2.5 w-2.5" />
        )}{" "}
        {labelFor(party)} sign
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            await recordLineAgreement({
              showId,
              lineKey,
              party,
              action: "disputed",
              amount,
            });
          })
        }
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium ring-1 ring-inset bg-white text-ink-700 ring-ink-200/80 hover:bg-rose-50 hover:text-rose-800 hover:ring-rose-200/80 transition-colors disabled:opacity-50"
      >
        <AlertTriangle className="h-2.5 w-2.5" /> Dispute
      </button>
    </div>
  );
}

function labelFor(p: Party) {
  if (p === "tm") return "TM";
  if (p === "agent") return "Agent";
  return "Mariana";
}

function formatTime(d: Date | string) {
  const dt = typeof d === "string" ? new Date(d) : d;
  return dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}
