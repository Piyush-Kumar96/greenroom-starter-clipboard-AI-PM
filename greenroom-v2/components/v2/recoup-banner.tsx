"use client";

import { useTransition } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { overrideRecoupPlacement } from "@/lib/v2Actions";
import { formatMoney } from "@/lib/format";

export function RecoupBanner({
  showId,
  label,
  amount,
  appliedInsideCap,
  insideCapTotal,
  outsideCapTotal,
  gap,
  source,
}: {
  showId: string;
  label: string;
  amount: number;
  appliedInsideCap: boolean;
  insideCapTotal: number;
  outsideCapTotal: number;
  gap: number;
  source: string;
}) {
  const [pending, startTransition] = useTransition();

  const otherTotal = appliedInsideCap ? outsideCapTotal : insideCapTotal;
  const otherLabel = appliedInsideCap ? "outside" : "inside";

  return (
    <div className="rounded-lg border border-amber-200/80 bg-amber-50/60 p-5 flex gap-3">
      <AlertTriangle className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
      <div className="flex-1">
        <div className="text-[13px] font-semibold text-amber-900">
          Recoup placement is ambiguous in the deal text — and explicit here.
        </div>
        <p className="text-[12.5px] text-ink-700 mt-1 leading-relaxed">
          The deal mentions{" "}
          <span className="font-medium">
            {label} ({formatMoney(amount)})
          </span>{" "}
          but doesn&apos;t specify whether it sits inside the expense cap or
          comes off gross separately. We&apos;ve applied it{" "}
          <span className="font-semibold">
            {appliedInsideCap ? "INSIDE" : "OUTSIDE"}
          </span>{" "}
          the cap (source:{" "}
          <span className="font-mono text-[11px]">{source}</span>).
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3 text-[12px]">
          <div className="rounded-md bg-white ring-1 ring-amber-200/60 px-3 py-2">
            <div className="eyebrow text-[10px] text-ink-500 mb-0.5">
              Current ({appliedInsideCap ? "inside" : "outside"} cap)
            </div>
            <div className="font-mono tabular text-[15px] font-semibold text-ink-900">
              {formatMoney(appliedInsideCap ? insideCapTotal : outsideCapTotal)}
            </div>
          </div>
          <div className="rounded-md bg-white ring-1 ring-amber-200/60 px-3 py-2">
            <div className="eyebrow text-[10px] text-ink-500 mb-0.5">
              If flipped ({otherLabel} cap)
            </div>
            <div className="font-mono tabular text-[15px] text-ink-700">
              {formatMoney(otherTotal)}
              <span className="text-[11px] text-ink-400 ml-1">
                ({otherTotal > (appliedInsideCap ? insideCapTotal : outsideCapTotal) ? "+" : "−"}
                {formatMoney(gap)})
              </span>
            </div>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await overrideRecoupPlacement({
                  showId,
                  insideCap: !appliedInsideCap,
                  recoupLabel: label,
                  recoupAmount: amount,
                  source: "override",
                  note: `Overridden to ${appliedInsideCap ? "outside" : "inside"} cap`,
                });
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium ring-1 ring-inset bg-white text-ink-800 ring-ink-200/80 hover:bg-ink-50 transition-colors disabled:opacity-50"
          >
            {pending && <Loader2 className="h-3 w-3 animate-spin" />}
            Override → apply {otherLabel.toUpperCase()} cap
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await overrideRecoupPlacement({
                  showId,
                  insideCap: appliedInsideCap,
                  recoupLabel: label,
                  recoupAmount: amount,
                  source: "resolved-with-agent",
                  note: `Confirmed with agent — ${appliedInsideCap ? "inside" : "outside"} cap`,
                });
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium ring-1 ring-inset bg-brand-700 text-white ring-brand-700 hover:bg-brand-800 transition-colors disabled:opacity-50"
          >
            Confirm with agent (current read)
          </button>
        </div>
        <p className="text-[11px] text-ink-500 mt-2 leading-relaxed">
          Every decision is logged on the settlement record — both the choice
          and who made it.
        </p>
      </div>
    </div>
  );
}
