/**
 * LifecycleStepper — horizontal progress strip for the settlement.
 *
 * Stages (left → right):
 *   1. Annex drafted        — canonical_deals exists
 *   2. Settlement drafted   — 3 sign-off rows created (settlement_signoffs.*)
 *   3. Awaiting sign-offs   — at least one party still pending; shows per-party chip
 *   4. Settled              — all 3 parties signed
 *
 * Any dispute keeps the strip at "Awaiting sign-offs" with a red disputed badge
 * on the offending party.
 */

import { Check, CircleDot, XCircle, MinusCircle } from "lucide-react";
import type { SettlementSignoff } from "@/db/schema";

type StageId = "annex" | "drafted" | "awaiting" | "settled";

export function LifecycleStepper({
  hasCanonicalDeal,
  partySignoffs,
}: {
  hasCanonicalDeal: boolean;
  partySignoffs: SettlementSignoff[];
}) {
  const generated = partySignoffs.length > 0;
  const signedCount = partySignoffs.filter((p) => p.status === "signed").length;
  const disputeCount = partySignoffs.filter((p) => p.status === "disputed").length;
  const allSigned = partySignoffs.length >= 3 && signedCount === partySignoffs.length;

  // Compute which stage is the *current* active one (the others are either
  // done or future).
  const current: StageId = allSigned
    ? "settled"
    : generated
      ? "awaiting"
      : hasCanonicalDeal
        ? "drafted"
        : "annex";

  const stages: { id: StageId; label: string; sub?: string }[] = [
    { id: "annex", label: "Annex drafted", sub: "Deal terms entered" },
    {
      id: "drafted",
      label: "Settlement drafted",
      sub: generated ? "Sign-off slots created" : "Click Generate settlement",
    },
    {
      id: "awaiting",
      label: "Awaiting sign-offs",
      sub: generated
        ? `${signedCount} of ${partySignoffs.length} signed${disputeCount > 0 ? ` · ${disputeCount} disputed` : ""}`
        : "—",
    },
    { id: "settled", label: "Settled", sub: allSigned ? "All parties signed" : "—" },
  ];

  return (
    <div className="rounded-lg border border-ink-200/80 bg-white p-5">
      <div className="flex items-center justify-between mb-1">
        <div className="text-[13px] font-semibold text-ink-900">
          Settlement lifecycle
        </div>
        <div className="text-[11px] text-ink-500">
          Derived from artifacts · no one types &ldquo;settled&rdquo;
        </div>
      </div>

      {/* Stepper row */}
      <div className="mt-4 flex items-stretch">
        {stages.map((stage, i) => {
          const isCurrent = stage.id === current;
          const isPast =
            stages.findIndex((s) => s.id === current) > i ||
            (stage.id === "annex" && hasCanonicalDeal) ||
            (stage.id === "drafted" && generated) ||
            (stage.id === "awaiting" && allSigned);
          const tone: "past" | "current" | "future" = isCurrent
            ? "current"
            : isPast
              ? "past"
              : "future";
          const disputed = stage.id === "awaiting" && disputeCount > 0;
          return (
            <div key={stage.id} className="flex-1 flex items-stretch min-w-0">
              <StepNode tone={tone} disputed={disputed} label={stage.label} sub={stage.sub} />
              {i < stages.length - 1 && (
                <div className="flex items-center px-1">
                  <div
                    className={`h-px w-full ${
                      isPast || (isCurrent && stage.id !== "settled")
                        ? "bg-brand-600/40"
                        : "bg-ink-200/60"
                    }`}
                    style={{ minWidth: 24 }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Per-party chip row — only when at awaiting/settled stage */}
      {generated && (
        <div className="mt-4 pt-3 border-t border-ink-100/80 grid grid-cols-3 gap-2">
          {(["agency", "venue_gm", "band"] as const).map((party) => {
            const row = partySignoffs.find((p) => p.party === party);
            return <PartyChip key={party} party={party} row={row} />;
          })}
        </div>
      )}
    </div>
  );
}

function StepNode({
  tone,
  disputed,
  label,
  sub,
}: {
  tone: "past" | "current" | "future";
  disputed?: boolean;
  label: string;
  sub?: string;
}) {
  const colour =
    disputed && tone === "current"
      ? "ring-rose-300/80 bg-rose-50"
      : tone === "current"
        ? "ring-brand-300/80 bg-brand-50/70"
        : tone === "past"
          ? "ring-brand-200/70 bg-brand-50/30"
          : "ring-ink-200/60 bg-canvas-soft/40";

  const icon =
    disputed && tone === "current" ? (
      <XCircle className="h-3.5 w-3.5 text-rose-700" />
    ) : tone === "past" ? (
      <Check className="h-3.5 w-3.5 text-brand-700" />
    ) : tone === "current" ? (
      <CircleDot className="h-3.5 w-3.5 text-brand-700" />
    ) : (
      <MinusCircle className="h-3.5 w-3.5 text-ink-300" />
    );

  return (
    <div className={`rounded-md ring-1 ring-inset ${colour} px-3 py-2 flex-1 min-w-0`}>
      <div className="flex items-center gap-1.5">
        {icon}
        <div
          className={`text-[11.5px] font-semibold truncate ${
            tone === "future" ? "text-ink-500" : "text-ink-900"
          }`}
        >
          {label}
        </div>
      </div>
      {sub && (
        <div
          className={`text-[10.5px] mt-0.5 truncate ${
            tone === "future" ? "text-ink-400" : "text-ink-600"
          }`}
        >
          {sub}
        </div>
      )}
    </div>
  );
}

function PartyChip({
  party,
  row,
}: {
  party: "agency" | "venue_gm" | "band";
  row?: SettlementSignoff;
}) {
  const status = row?.status ?? "pending";
  const title = party === "agency" ? "Agency" : party === "venue_gm" ? "Venue GM" : "Band";

  const cls =
    status === "signed"
      ? "bg-brand-50 ring-brand-200/60 text-brand-900"
      : status === "disputed"
        ? "bg-rose-50 ring-rose-200/60 text-rose-900"
        : "bg-canvas-soft/40 ring-ink-200/60 text-ink-700";

  const Icon =
    status === "signed" ? Check : status === "disputed" ? XCircle : CircleDot;

  return (
    <div className={`rounded-md ring-1 ring-inset ${cls} px-2.5 py-1.5 flex items-center gap-2`}>
      <Icon
        className={`h-3 w-3 shrink-0 ${
          status === "signed"
            ? "text-brand-700"
            : status === "disputed"
              ? "text-rose-700"
              : "text-ink-400"
        }`}
      />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold truncate">
          {title} · <span className="font-normal uppercase tracking-wider text-[9.5px]">{status}</span>
        </div>
        <div className="text-[10px] text-ink-500 truncate">
          {row?.partyName ?? "—"}
        </div>
      </div>
    </div>
  );
}
