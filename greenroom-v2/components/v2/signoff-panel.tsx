"use client";

/**
 * SignoffPanel — the 3-slot settlement sign-off block on /shows/[id]/settle.
 *
 *  Slot 1: Agency SPOC (signs on behalf of the agency)
 *  Slot 2: Venue GM (Mariana's manager)
 *  Slot 3: Band (electronic signature, in-person or via email)
 *
 * Status across the three drives the deal's overall lifecycle:
 *   drafted → awaiting_signoffs → settled (when all three signed).
 */

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, Mail, XCircle } from "lucide-react";
import { recordSettlementSignoff } from "@/lib/v2Actions";
import type { SettlementSignoff } from "@/db/schema";

const PARTY_TITLE: Record<"agency" | "venue_gm" | "band", string> = {
  agency: "Agency sign-off",
  venue_gm: "Venue GM sign-off",
  band: "Band sign-off",
};

const PARTY_HINT: Record<"agency" | "venue_gm" | "band", string> = {
  agency:
    "Agent SPOC confirms the agency-side numbers (split, recoup placement, bonus triggers).",
  venue_gm: "Mariana's manager — the GM at The Crescent — confirms venue-side.",
  band: "Electronic signature — captured in person at settlement or via the live link.",
};

export function SignoffPanel({
  showId,
  signoffs,
}: {
  showId: string;
  signoffs: SettlementSignoff[];
}) {
  const allSigned =
    signoffs.length >= 3 && signoffs.every((s) => s.status === "signed");
  const anyDispute = signoffs.some((s) => s.status === "disputed");

  return (
    <div className="rounded-lg border border-ink-200/80 bg-white p-5">
      <div className="flex items-baseline justify-between mb-1">
        <div className="text-[13px] font-semibold text-ink-900">
          Settlement sign-offs
        </div>
        <div className="text-[11px] text-ink-500">
          {allSigned ? "All 3 signed · settled" : anyDispute ? "Dispute open" : `${signoffs.filter((s) => s.status === "signed").length} of 3 signed`}
        </div>
      </div>
      <div className="text-[11.5px] text-ink-500 mb-3 leading-relaxed">
        3 sign-offs needed. Status of the settlement is derived from this
        table — no one types &ldquo;settled&rdquo;.
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(["agency", "venue_gm", "band"] as const).map((party) => {
          const row =
            signoffs.find((s) => s.party === party) ??
            ({
              id: `pending_${party}`,
              showId,
              venueId: "",
              party,
              partyName: null,
              partyEmail: null,
              status: "pending" as const,
              sentAt: null,
              signedAt: null,
              signedByToken: null,
              disputeNote: null,
              liveLinkToken: null,
              createdAt: new Date(),
            } as SettlementSignoff);
          return <SignoffSlot key={party} showId={showId} slot={row} />;
        })}
      </div>
    </div>
  );
}

function SignoffSlot({
  showId,
  slot,
}: {
  showId: string;
  slot: SettlementSignoff;
}) {
  const [pending, startTransition] = useTransition();
  const [showDisputeBox, setShowDisputeBox] = useState(false);
  const [disputeNote, setDisputeNote] = useState("");

  const accent =
    slot.status === "signed"
      ? "ring-brand-200/70 bg-brand-50/30"
      : slot.status === "disputed"
        ? "ring-rose-200/70 bg-rose-50/30"
        : "ring-ink-200/60 bg-canvas-soft/30";

  function act(action: "signed" | "disputed", note?: string) {
    startTransition(async () => {
      await recordSettlementSignoff({
        showId,
        party: slot.party,
        action,
        note,
      });
      setShowDisputeBox(false);
      setDisputeNote("");
    });
  }

  return (
    <div className={`rounded-md ring-1 ${accent} p-3 flex flex-col gap-2`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] font-semibold text-ink-900">
            {PARTY_TITLE[slot.party]}
          </div>
          <div className="text-[10.5px] text-ink-500 truncate">
            {slot.partyName ?? "—"}
            {slot.partyEmail && (
              <>
                {" · "}
                <span className="font-mono">{slot.partyEmail}</span>
              </>
            )}
          </div>
        </div>
        <StatusPill status={slot.status} />
      </div>
      <div className="text-[10.5px] text-ink-500 leading-snug">
        {PARTY_HINT[slot.party]}
      </div>
      {slot.status === "signed" && slot.signedAt && (
        <div className="text-[10.5px] text-brand-700 font-mono">
          Signed {new Date(slot.signedAt).toLocaleString()}
        </div>
      )}
      {slot.status === "disputed" && slot.disputeNote && (
        <div className="text-[11px] text-rose-800 bg-white rounded p-2 ring-1 ring-rose-200/60">
          {slot.disputeNote}
        </div>
      )}
      {slot.status !== "signed" && (
        <div className="flex items-center gap-1.5 pt-1 border-t border-ink-100/80">
          <button
            type="button"
            onClick={() => act("signed")}
            disabled={pending}
            className="inline-flex items-center gap-1 text-[11.5px] font-medium px-2 py-1 rounded-md ring-1 ring-inset bg-white text-brand-800 ring-brand-200/80 hover:bg-brand-50 disabled:opacity-50"
          >
            {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
            Mark signed
          </button>
          <button
            type="button"
            onClick={() => setShowDisputeBox((v) => !v)}
            disabled={pending}
            className="inline-flex items-center gap-1 text-[11.5px] font-medium px-2 py-1 rounded-md ring-1 ring-inset bg-white text-rose-800 ring-rose-200/80 hover:bg-rose-50 disabled:opacity-50"
          >
            <XCircle className="h-3 w-3" />
            Dispute
          </button>
          {slot.partyEmail && (
            <a
              href={`mailto:${slot.partyEmail}?subject=Settlement+sign-off+request`}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium px-2 py-1 rounded-md ring-1 ring-inset bg-white text-ink-700 ring-ink-200/80 hover:bg-ink-50 ml-auto"
            >
              <Mail className="h-3 w-3" />
              Email
            </a>
          )}
        </div>
      )}
      {showDisputeBox && (
        <div className="space-y-1.5">
          <textarea
            value={disputeNote}
            onChange={(e) => setDisputeNote(e.target.value)}
            placeholder="Why is this disputed? (e.g. recoup placement, expense category, bonus trigger…)"
            rows={2}
            className="w-full rounded-md ring-1 ring-rose-200/60 bg-white px-2 py-1.5 text-[11.5px] focus:outline-none focus:ring-2 focus:ring-rose-500"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setShowDisputeBox(false)}
              className="text-[11px] px-2 py-1 rounded-md text-ink-500 hover:text-ink-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => act("disputed", disputeNote || undefined)}
              disabled={pending}
              className="text-[11px] px-2 py-1 rounded-md font-medium bg-rose-700 text-white hover:bg-rose-800 disabled:opacity-50"
            >
              Confirm dispute
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusPill({
  status,
}: {
  status: "pending" | "sent" | "signed" | "disputed";
}) {
  const map: Record<typeof status, { cls: string; label: string }> = {
    pending: { cls: "bg-ink-100 text-ink-700", label: "pending" },
    sent: { cls: "bg-amber-100 text-amber-800", label: "sent" },
    signed: { cls: "bg-brand-100 text-brand-800", label: "signed" },
    disputed: { cls: "bg-rose-100 text-rose-800", label: "disputed" },
  };
  const m = map[status];
  return (
    <span
      className={`inline-flex items-center px-1.5 py-px rounded text-[9.5px] font-mono uppercase tracking-wider ${m.cls}`}
    >
      {m.label}
    </span>
  );
}
