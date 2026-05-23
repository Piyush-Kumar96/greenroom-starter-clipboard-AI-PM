import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  FileSpreadsheet,
  AlertCircle,
  Clock,
  FileText,
} from "lucide-react";
import { getShowBundle } from "@/lib/v2Queries";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { StatusBadge, DealTypeBadge, PlainBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatMoney,
  formatMoneyCompact,
  formatShowDateFull,
  relativeShowDate,
} from "@/lib/format";
import { DealAnnexForm } from "@/components/v2/deal-annex-form";
import { LifecyclePill } from "@/components/v2/lifecycle-pill";
import { ExpensesEditor } from "@/components/v2/expenses-editor";

const COMP_LABELS: Record<string, string> = {
  artist_gl: "Artist guest list",
  label: "Label / management",
  press: "Press",
  venue_staff: "Venue staff",
  sponsor: "Sponsor",
  promo: "Promo / radio",
  other: "Other",
};

export default async function ShowDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await getShowBundle(id);
  if (!data) notFound();

  const {
    show,
    artist,
    agent,
    agency,
    deal,
    canonicalDeal,
    settlement,
    ticketSales,
    expenses,
    comps,
    partySignoffs,
  } = data;

  const grossSoFar = ticketSales.reduce((sum, t) => sum + t.gross, 0);
  const totalFees = ticketSales.reduce((sum, t) => sum + t.fees, 0);
  const totalTickets = ticketSales.reduce((sum, t) => sum + (t.qty ?? 0), 0);
  const totalExpenses = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);
  const absorbedTotal = expenses
    .filter((e) => e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);

  const totalCompCount = comps.reduce((s, c) => s + c.count, 0);
  const compsCountingTowardGross = comps
    .filter((c) => c.countsTowardGross)
    .reduce((s, c) => s + c.count, 0);

  const isDisputed = settlement?.status === "disputed";

  const todayStr = new Date().toISOString().slice(0, 10);
  const showInFuture = show.date > todayStr;

  // Derive the v2 lifecycle status — canonical deal status, augmented by the
  // 3-party sign-off state.
  const allSigned =
    partySignoffs.length >= 3 && partySignoffs.every((p) => p.status === "signed");
  const anyDisputeV2 = partySignoffs.some((p) => p.status === "disputed");
  const v2Status = !canonicalDeal
    ? "no_annex"
    : allSigned
      ? "settled"
      : anyDisputeV2
        ? "dispute"
        : canonicalDeal.status === "settlement_drafted"
          ? "settlement_drafted"
          : canonicalDeal.status === "awaiting_signoffs"
            ? "awaiting_signoffs"
            : "annex_drafted";

  return (
    <div className="max-w-[1600px] mx-auto">
      {/* Poster header */}
      <div className={`px-12 pt-10 pb-14 ${isDisputed ? "bg-gradient-to-b from-rose-50/40 to-canvas" : "bg-gradient-to-b from-brand-50/30 to-canvas"}`}>
        <Link
          href="/shows"
          className="inline-flex items-center gap-1 text-[12px] text-ink-400 hover:text-ink-900 mb-8 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All shows
        </Link>

        <div className="flex items-start justify-between gap-6">
          <div>
            <div className="flex items-center gap-1.5 mb-4">
              {/* Pre-show stage from v1 show.status only when relevant (otherwise
                  v2 lifecycle covers it). */}
              {["booked", "advanced", "day_of"].includes(show.status) && (
                <StatusBadge status={show.status} />
              )}
              {canonicalDeal && <DealTypeBadge type={canonicalDeal.dealType} />}
              {!canonicalDeal && deal && <DealTypeBadge type={deal.dealType} />}
              <LifecyclePill status={v2Status} />
            </div>
            <h1
              className="font-display text-[56px] font-medium text-ink-900 leading-[1.02]"
              style={{ letterSpacing: "-0.025em", fontOpticalSizing: "auto" }}
            >
              {artist?.name ?? "—"}
            </h1>
            <div className="text-[14px] text-ink-400 mt-3 flex items-center gap-2">
              <span className="text-ink-600 font-medium">{formatShowDateFull(show.date)}</span>
              <span className="text-ink-300">·</span>
              <span>{relativeShowDate(show.date)}</span>
              <span className="text-ink-200">·</span>
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                doors {show.doorsTime} · set {show.setTime}
              </span>
            </div>
          </div>
          <Link href={`/shows/${show.id}/settle`} className="mt-6 shrink-0">
            <Button variant="brand" size="lg">
              <FileSpreadsheet className="h-4 w-4" />
              {v2Status === "settled"
                ? "View settlement"
                : v2Status === "awaiting_signoffs" || v2Status === "settlement_drafted"
                  ? "Open settlement"
                  : canonicalDeal
                    ? "Generate settlement"
                    : "Settle show"}
            </Button>
          </Link>
        </div>

        {/* Key numbers strip */}
        <div className="flex items-baseline gap-10 mt-8 pt-5 border-t border-ink-200/40">
          <MiniStat label="Gross" value={formatMoneyCompact(grossSoFar)} />
          <MiniStat label="Tickets" value={String(totalTickets)} />
          <MiniStat label="Expenses" value={formatMoneyCompact(totalExpenses)} />
          {settlement?.totalToArtist != null && (
            <MiniStat label="To artist" value={formatMoneyCompact(settlement.totalToArtist)} accent />
          )}
        </div>
      </div>

      <div className="px-12 pb-12">
        {show.internalNotes && (
          <div className="mb-8 mt-1 rounded-lg bg-amber-50/50 ring-1 ring-amber-200/60 p-5 flex gap-3">
            <AlertCircle className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
            <div>
              <div className="eyebrow text-[10px] text-amber-800 mb-1.5">
                Mariana&apos;s notes
              </div>
              <div className="text-[13px] text-ink-800 leading-relaxed">
                {show.internalNotes}
              </div>
            </div>
          </div>
        )}

        {/* Deal terms — now hosts the structured annex form */}
        <Card accent="brand" className="mt-2">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-ink-500" />
                Deal terms · annex
              </CardTitle>
              <CardDescription>
                The structured deal annex. Configure terms, caps, recoups and
                bonus rules — then generate the settlement.
                {deal?.dealNotesFreetext && (
                  <span className="block mt-1 text-ink-400">
                    Original deal email is pre-filled into the prose box below.
                  </span>
                )}
              </CardDescription>
            </div>
            {canonicalDeal && <DealTypeBadge type={canonicalDeal.dealType} />}
          </CardHeader>
          <CardContent>
            <DealAnnexForm
              showId={show.id}
              initial={canonicalDeal}
              prosePrefill={deal?.dealNotesFreetext ?? undefined}
              ticketSales={ticketSales}
              expenses={expenses}
              comps={comps}
              showInFuture={showInFuture}
              agentDefaults={{ name: agent?.name, email: agent?.email }}
            />
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-5">
          {/* Artist & agent */}
          <Card>
            <CardHeader>
              <CardTitle>Artist & agent</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FieldRow label="Artist" value={artist?.name ?? "—"} />
              <FieldRow
                label="Genre"
                value={
                  <span className="capitalize">{artist?.genre ?? "—"}</span>
                }
              />
              <FieldRow
                label="Prior shows here"
                value={String(artist?.priorShowCount ?? 0)}
                mono
              />
              <FieldRow
                label="Agent"
                value={
                  agent
                    ? `${agent.name}${agency ? ` · ${agency.name}` : ""}`
                    : "—"
                }
              />
              {agent?.preferencesNotes && (
                <div>
                  <div className="eyebrow text-[10px] text-ink-500 mb-2">
                    Agent notes
                  </div>
                  <div className="text-[12.5px] text-ink-800 bg-amber-50/50 ring-1 ring-amber-200/50 rounded-lg p-3 leading-relaxed">
                    {agent.preferencesNotes}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Box office */}
          <Card>
            <CardHeader>
              <CardTitle>Box office</CardTitle>
              <CardDescription>From integrated ticketing.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div>
                  <div className="eyebrow text-[10px] text-ink-400">Gross</div>
                  <div className="text-[28px] font-mono tabular font-semibold text-ink-900 mt-1 leading-none">
                    {formatMoneyCompact(grossSoFar)}
                  </div>
                </div>
                {totalTickets > 0 ? (
                  <div className="text-[12px] text-ink-500 pt-4 border-t border-ink-100/80 leading-relaxed">
                    <span className="font-mono tabular font-medium text-ink-700">
                      {totalTickets}
                    </span>{" "}
                    tickets ·{" "}
                    <span className="font-mono tabular">
                      {formatMoney(totalFees)}
                    </span>{" "}
                    in fees
                    <div className="mt-1.5 text-ink-400">
                      Net{" "}
                      <span className="font-mono tabular text-ink-700">
                        {formatMoneyCompact(grossSoFar - totalFees)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-[12px] text-ink-400 pt-3 border-t border-ink-100/80">
                    {showInFuture ? "Show hasn't happened yet." : "No sales yet."}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Signoff snapshot — only when settlement is drafted */}
          <Card>
            <CardHeader>
              <CardTitle>Sign-offs</CardTitle>
              <CardDescription>
                {canonicalDeal && partySignoffs.length > 0
                  ? "3-party settlement sign-off."
                  : "Will be created when settlement is generated."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {partySignoffs.length === 0 ? (
                <div className="text-[12px] text-ink-400">
                  Generate settlement to create sign-off slots.
                </div>
              ) : (
                partySignoffs.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between text-[12px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink-800">
                        {prettyParty(p.party)}
                      </div>
                      <div className="text-[10.5px] text-ink-500 truncate">
                        {p.partyName ?? "—"}
                      </div>
                    </div>
                    <SignoffStatusPill status={p.status} />
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Comps */}
          <Card className="md:col-span-2">
            <CardHeader>
              <div>
                <CardTitle>Comps</CardTitle>
                <CardDescription>
                  {totalCompCount} comp tickets across {comps.length}{" "}
                  categor{comps.length === 1 ? "y" : "ies"}.
                  {compsCountingTowardGross > 0 && (
                    <>
                      {" "}
                      <span className="text-amber-700 font-medium">
                        {compsCountingTowardGross} count toward gross.
                      </span>
                    </>
                  )}
                </CardDescription>
              </div>
              <PlainBadge variant="default">
                {totalCompCount} total
              </PlainBadge>
            </CardHeader>
            <CardContent>
              {comps.length === 0 ? (
                <div className="text-[13px] text-ink-400">
                  No comps recorded for this show.
                </div>
              ) : (
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-left border-b border-ink-100/80">
                      <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold">Category</th>
                      <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold text-right">Count</th>
                      <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold text-right">Face value</th>
                      <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold text-right">Counts toward gross?</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100/60">
                    {comps.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5">
                          {COMP_LABELS[c.category] ?? c.category}
                          {c.notes && (
                            <span className="text-ink-400 ml-1">· {c.notes}</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular">{c.count}</td>
                        <td className="py-2.5 text-right font-mono tabular text-ink-500">
                          {formatMoney(c.faceValue * c.count)}
                        </td>
                        <td className="py-2.5 text-right">
                          {c.countsTowardGross ? (
                            <span className="text-amber-700 font-medium">Yes</span>
                          ) : (
                            <span className="text-ink-400">No</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          {/* Expenses */}
          <Card className="md:col-span-3">
            <CardHeader>
              <div>
                <CardTitle>Expenses</CardTitle>
                <CardDescription>
                  Ticketing pulls straight from the POS and is immutable. Other
                  categories are editable — finalize them on the day once
                  receipts are in. Flows through to the settlement calculator.
                </CardDescription>
              </div>
              {absorbedTotal > 0 && (
                <PlainBadge variant="amber">
                  {formatMoney(absorbedTotal)} absorbed
                </PlainBadge>
              )}
            </CardHeader>
            <CardContent>
              <ExpensesEditor
                showId={show.id}
                expenses={expenses.map((e) => ({
                  id: e.id,
                  category: e.category,
                  amount: e.overrideAmount ?? e.amount,
                  description: e.description,
                  absorbedByVenue: e.absorbedByVenue,
                }))}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div>
      <div className="eyebrow text-[9px] text-ink-400">{label}</div>
      <div className={`text-[18px] font-mono tabular font-semibold mt-0.5 leading-none ${accent ? "text-brand-700" : "text-ink-900"}`}>
        {value}
      </div>
    </div>
  );
}

function FieldRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div>
      <div className="eyebrow text-[10px] text-ink-500 mb-1">{label}</div>
      <div className={`text-[13px] text-ink-900 ${mono ? "font-mono tabular" : ""}`}>
        {value}
      </div>
    </div>
  );
}

function prettyParty(p: "agency" | "venue_gm" | "band") {
  return p === "agency"
    ? "Agency"
    : p === "venue_gm"
      ? "Venue GM"
      : "Band / management";
}

function SignoffStatusPill({
  status,
}: {
  status: "pending" | "sent" | "signed" | "disputed";
}) {
  const v: "default" | "amber" | "brand" | "rose" =
    status === "signed"
      ? "brand"
      : status === "disputed"
        ? "rose"
        : status === "sent"
          ? "amber"
          : "default";
  return <PlainBadge variant={v}>{status}</PlainBadge>;
}
