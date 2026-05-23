/**
 * /shows/[id]/settle — v2 rebuilt as a provenanced single-statement screen.
 *
 * Visual order matches WIREFRAMES.md §1:
 *   header (artist + deal recap) → recoup banner if ambiguous → statement
 *   (each line expands inline to provenance + carries TM/agent chips) →
 *   send-for-sign-off → audit trail.
 *
 * Settlement status is derived from line_agreements, not typed.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  ListTree,
  ScrollText,
  Sparkles,
  Pencil,
} from "lucide-react";
import { getShowBundle } from "@/lib/v2Queries";
import { buildStatement, type SettleLine, type Provenance } from "@/lib/v2Settlement";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { DealTypeBadge, PlainBadge } from "@/components/ui/badge";
import { formatMoney, formatShowDateFull } from "@/lib/format";
import { LineChip } from "@/components/v2/line-chip";
import { RecoupBanner } from "@/components/v2/recoup-banner";
import { SignoffForm } from "@/components/v2/signoff-form";
import { SignoffPanel } from "@/components/v2/signoff-panel";
import { LifecyclePill, type LifecycleStatus } from "@/components/v2/lifecycle-pill";
import { LifecycleStepper } from "@/components/v2/lifecycle-stepper";
import { GenerateSettlementButton } from "@/components/v2/generate-settlement-button";
import { ExpenseRowEditor } from "@/components/v2/expense-row-editor";

export default async function SettlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await getShowBundle(id);
  if (!data) notFound();

  const { show, artist, agent, agency, venue, canonicalDeal, partySignoffs } = data;

  const statement = buildStatement({
    showId: id,
    canonicalDeal,
    ticketSales: data.ticketSales,
    expenses: data.expenses,
    comps: data.comps,
    recoups: data.recoups,
    venueCapacity: venue?.capacity,
    recordedTotalToArtist: data.settlement?.totalToArtist,
  });

  // ---- Derive line-level status from line_agreements (per-line) ----
  const agreements = data.lineAgreements;
  const finalLineAgreements = agreements.filter((a) => a.lineKey === "total_to_artist");
  const anyDispute = agreements.some((a) => a.action === "disputed");
  const tmSignedFinal = finalLineAgreements.some((a) => a.party === "tm" && a.action === "agreed");
  const agentSignedFinal = finalLineAgreements.some((a) => a.party === "agent" && a.action === "agreed");
  const derivedStatus: "draft" | "in_review" | "disputed" | "signed" = anyDispute
    ? "disputed"
    : tmSignedFinal && agentSignedFinal
      ? "signed"
      : tmSignedFinal || agentSignedFinal
        ? "in_review"
        : "draft";

  // ---- Derive the overall lifecycle status (drafted → awaiting → settled) ----
  const allSigned =
    partySignoffs.length >= 3 && partySignoffs.every((p) => p.status === "signed");
  const anyDisputeParty = partySignoffs.some((p) => p.status === "disputed");
  const settlementGenerated = partySignoffs.length > 0;
  const lifecycle: LifecycleStatus = !canonicalDeal
    ? "no_annex"
    : allSigned
      ? "settled"
      : anyDisputeParty
        ? "dispute"
        : settlementGenerated
          ? "awaiting_signoffs"
          : "annex_drafted";

  function chipFor(lineKey: string, party: "tm" | "agent" | "mariana") {
    const matches = agreements
      .filter((a) => a.lineKey === lineKey && a.party === party)
      .sort((a, b) => +new Date(b.at) - +new Date(a.at));
    return matches[0]
      ? { action: matches[0].action as "agreed" | "disputed", at: matches[0].at }
      : { action: null as null | "agreed" | "disputed", at: null };
  }

  if (!canonicalDeal) {
    return (
      <div className="px-12 py-10 max-w-[1500px] mx-auto">
        <BackLink showId={show.id} />
        <Card accent="amber">
          <CardContent className="py-12 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 ring-1 ring-amber-200/80 mb-5">
              <FileText className="h-5 w-5 text-amber-700" />
            </div>
            <h2 className="font-display text-[22px] font-medium text-ink-900 mb-2">
              No deal annex entered yet.
            </h2>
            <p className="text-[13px] text-ink-500 max-w-md mx-auto leading-relaxed mb-6">
              Settlement is a provenanced artifact. It can&apos;t be built without
              a structured deal annex. Mariana enters the annex once; the same
              annex feeds the show-night statement.
            </p>
            <Link
              href={`/shows/${show.id}`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-[13px] font-medium bg-brand-700 text-white hover:bg-brand-800 transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" /> Enter deal annex
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="px-12 py-10 max-w-[1500px] mx-auto">
      <BackLink showId={show.id} />

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-1.5 mb-4">
          <PlainBadge variant="sky">v2 · provenanced</PlainBadge>
          <DealTypeBadge type={canonicalDeal.dealType} />
          <LifecyclePill status={lifecycle} />
          <DerivedStatusBadge status={derivedStatus} />
        </div>
        <h1
          className="font-display text-[40px] font-medium text-ink-900 leading-[1.05]"
          style={{ letterSpacing: "-0.02em" }}
        >
          Settlement · {artist?.name}
        </h1>
        <div className="text-[13px] text-ink-500 mt-2">
          {formatShowDateFull(show.date)} · {venue?.name} ·{" "}
          {agent?.name ? (
            <>
              agent {agent.name}
              {agency?.name && <> ({agency.name})</>}
            </>
          ) : (
            "no agent"
          )}
        </div>
        <DealRecap deal={canonicalDeal} />
        <div className="mt-3 flex gap-2">
          <Link
            href={`/shows/${show.id}`}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium ring-1 ring-inset bg-white text-ink-700 ring-ink-200/80 hover:bg-ink-50"
          >
            <Pencil className="h-3 w-3" /> Edit deal annex
          </Link>
          {!settlementGenerated && (
            <GenerateSettlementButton showId={show.id} />
          )}
        </div>
      </div>

      {/* Lifecycle stepper — always present, gives the report a status header */}
      <div className="mb-6">
        <LifecycleStepper
          hasCanonicalDeal={!!canonicalDeal}
          partySignoffs={partySignoffs}
        />
      </div>

      {/* 3-party signoff panel — actionable controls; visible once generated */}
      {settlementGenerated && (
        <div className="mb-6">
          <SignoffPanel showId={show.id} signoffs={partySignoffs} />
        </div>
      )}

      {/* Recoup ambiguity banner */}
      {statement.recoupAmbiguity && (
        <div className="mb-6">
          <RecoupBanner
            showId={id}
            label={statement.recoupAmbiguity.label}
            amount={statement.recoupAmbiguity.amount}
            appliedInsideCap={statement.recoupAmbiguity.appliedInsideCap}
            insideCapTotal={statement.recoupAmbiguity.insideCapTotal}
            outsideCapTotal={statement.recoupAmbiguity.outsideCapTotal}
            gap={statement.recoupAmbiguity.gap}
            source={statement.recoupAmbiguity.source}
          />
        </div>
      )}

      {/* The statement */}
      <Card accent="brand">
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-1.5">
              <ScrollText className="h-3.5 w-3.5 text-ink-500" />
              Settlement statement
            </CardTitle>
            <CardDescription>
              Each line expands to its source. TM and agent each sign per line —
              every chip is timestamped and immutable.
            </CardDescription>
          </div>
          <PlainBadge variant="brand">
            {agreements.length} line action{agreements.length === 1 ? "" : "s"}{" "}
            recorded
          </PlainBadge>
        </CardHeader>
        <CardContent className="px-0 py-0">
          {statement.lines.map((line, i) => (
            <StatementRow
              key={line.key + i}
              showId={id}
              line={line}
              tmChip={chipFor(line.key, "tm")}
              agentChip={chipFor(line.key, "agent")}
              isLast={i === statement.lines.length - 1}
            />
          ))}
        </CardContent>
      </Card>

      {data.settlement?.totalToArtist != null &&
        Math.abs(data.settlement.totalToArtist - statement.totalToArtist) > 1 && (
          <div className="text-[11.5px] text-ink-400 mt-4 italic">
            Note: previously-recorded number for this show was{" "}
            <span className="font-mono tabular">
              {formatMoney(data.settlement.totalToArtist)}
            </span>{" "}
            — a gap of{" "}
            <span className="font-mono tabular">
              {formatMoney(
                Math.abs(data.settlement.totalToArtist - statement.totalToArtist),
              )}
            </span>{" "}
            vs the v2 recompute. Internal only.
          </div>
        )}

      {/* Send for sign-off */}
      <div className="mt-10">
        <SignoffForm
          showId={id}
          kind="settlement"
          artistName={artist?.name ?? "this show"}
          defaultRecipients={[
            ...(agent?.email
              ? [{ email: agent.email, label: `${agent.name} · agent`, defaultChecked: true }]
              : []),
            ...(artist?.managerEmail
              ? [
                  {
                    email: artist.managerEmail,
                    label: `${artist.name} mgmt`,
                    defaultChecked: true,
                  },
                ]
              : []),
          ]}
          defaultSubject={`Settlement — ${artist?.name} · ${formatShowDateFull(show.date)}`}
          defaultBody={`Hi ${agent?.name?.split(" ")[0] ?? "there"} —

Settlement for ${artist?.name} (${formatShowDateFull(show.date)}) is ready for sign-off.

Total to artist: ${formatMoney(statement.totalToArtist)}
${
  statement.recoupAmbiguity
    ? `\nOne assumption is flagged on the marketing recoup line — applied ${statement.recoupAmbiguity.appliedInsideCap ? "inside" : "outside"} the expense cap. The live link shows the math and lets you flip it if your read differs.\n`
    : ""
}
Live link below — same statement, same sources, you can per-line agree or dispute.

— ${venue?.name ?? "the venue"}`}
        />
      </div>

      {/* Audit trail */}
      {agreements.length > 0 && (
        <Card className="mt-8">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-1.5">
                <ListTree className="h-3.5 w-3.5 text-ink-500" /> Audit trail
              </CardTitle>
              <CardDescription>
                Every line decision, in order. This list is the settlement&apos;s
                status — no one types &ldquo;disputed&rdquo; or &ldquo;signed&rdquo;.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="divide-y divide-ink-100/80">
            {agreements.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center gap-3 text-[12px]">
                <span className="font-mono tabular text-[11px] text-ink-400 w-32">
                  {new Date(a.at).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
                <PlainBadge variant={a.action === "agreed" ? "brand" : "rose"}>
                  {a.party} {a.action}
                </PlainBadge>
                <span className="text-ink-700">{prettyLineKey(a.lineKey)}</span>
                {a.amount != null && (
                  <span className="font-mono tabular text-ink-500 ml-auto">
                    {formatMoney(a.amount)}
                  </span>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function BackLink({ showId }: { showId: string }) {
  return (
    <Link
      href={`/shows/${showId}`}
      className="inline-flex items-center gap-1 text-[12px] text-ink-400 hover:text-ink-900 mb-6 transition-colors"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Back to show
    </Link>
  );
}

function DerivedStatusBadge({
  status,
}: {
  status: "draft" | "in_review" | "disputed" | "signed";
}) {
  const map = {
    draft: { v: "default" as const, t: "Draft · awaiting sign-off" },
    in_review: { v: "amber" as const, t: "In review · partial sign-off" },
    disputed: { v: "rose" as const, t: "Disputed · one or more lines contested" },
    signed: { v: "brand" as const, t: "Signed · all parties on every line" },
  };
  return (
    <span className="inline-flex items-center gap-1.5">
      <PlainBadge variant={map[status].v}>{map[status].t}</PlainBadge>
      <span className="text-[10.5px] text-ink-400">(derived from artifacts)</span>
    </span>
  );
}

function DealRecap({
  deal,
}: {
  deal: NonNullable<Awaited<ReturnType<typeof getShowBundle>>>["canonicalDeal"];
}) {
  if (!deal) return null;
  const parts: string[] = [];
  if (deal.dealType === "vs") {
    parts.push(
      `${formatMoney(deal.guaranteeAmount)} vs ${(deal.percentage ?? 0) * 100}% of ${deal.percentageBasis}`,
    );
  } else if (deal.dealType === "flat") {
    parts.push(`flat ${formatMoney(deal.guaranteeAmount)}`);
  } else if (deal.dealType === "percentage_of_net") {
    parts.push(`${(deal.percentage ?? 0) * 100}% of net`);
  } else if (deal.dealType === "percentage_of_gross") {
    parts.push(`${(deal.percentage ?? 0) * 100}% of gross`);
  } else if (deal.dealType === "door") {
    parts.push("door deal");
  }
  if (deal.expenseCap != null) parts.push(`cap ${formatMoney(deal.expenseCap)}`);
  if (deal.hospitalityCap != null)
    parts.push(`hosp cap ${formatMoney(deal.hospitalityCap)}`);
  return (
    <div className="mt-3 text-[12.5px] text-ink-700 font-mono">
      {parts.join(" · ")}
    </div>
  );
}

function StatementRow({
  showId,
  line,
  tmChip,
  agentChip,
}: {
  showId: string;
  line: SettleLine;
  tmChip: { action: "agreed" | "disputed" | null; at: Date | null };
  agentChip: { action: "agreed" | "disputed" | null; at: Date | null };
  isLast: boolean;
}) {
  const isFinal = line.sign === "final";
  const isSubtotal = line.sign === "subtotal";
  const indent = line.sign === "subtract" || line.sign === "multiplier" ? "pl-7" : "";

  return (
    <div
      className={[
        "px-5",
        isFinal
          ? "bg-brand-50/30 border-t border-ink-200/60"
          : "border-b border-ink-100/60",
      ].join(" ")}
    >
      <details className="group">
        <summary className="list-none cursor-pointer py-3.5 flex items-start gap-3 hover:bg-canvas-soft/30 -mx-5 px-5 transition-colors">
          <ChevronRight className="h-3.5 w-3.5 text-ink-400 mt-1 transition-transform group-open:rotate-90 shrink-0" />
          <div className={`flex-1 min-w-0 ${indent}`}>
            <div className="flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <div
                  className={
                    isFinal
                      ? "text-[14px] font-semibold text-ink-900"
                      : isSubtotal
                        ? "text-[13px] font-medium text-ink-800"
                        : "text-[13px] text-ink-700"
                  }
                >
                  {line.label}
                  {line.ambiguous && (
                    <Sparkles className="inline h-3 w-3 text-amber-600 ml-1.5" />
                  )}
                </div>
                {line.note && (
                  <div className="text-[11.5px] text-ink-500 mt-0.5 leading-snug">
                    {line.note}
                  </div>
                )}
              </div>
              <div
                className={[
                  "font-mono tabular text-right shrink-0",
                  isFinal
                    ? "text-[22px] font-semibold text-ink-900"
                    : isSubtotal
                      ? "text-[15px] font-semibold text-ink-900"
                      : "text-[13.5px] text-ink-900",
                ].join(" ")}
              >
                {line.value < 0
                  ? `(${formatMoney(-line.value)})`
                  : formatMoney(line.value)}
              </div>
            </div>
          </div>
        </summary>
        <div className="pb-4 pl-7 -mt-1 space-y-2">
          {line.provenance.map((p, i) => (
            <ProvenanceBlock key={i} prov={p} showId={showId} />
          ))}
        </div>
      </details>

      {!isSubtotal && (
        <div className="pl-7 pb-3 flex items-center gap-2 flex-wrap">
          <LineChip
            showId={showId}
            lineKey={line.key}
            amount={line.value}
            party="tm"
            existingAction={tmChip.action}
            at={tmChip.at}
          />
          <LineChip
            showId={showId}
            lineKey={line.key}
            amount={line.value}
            party="agent"
            existingAction={agentChip.action}
            at={agentChip.at}
          />
        </div>
      )}
    </div>
  );
}

function ProvenanceBlock({
  prov,
  showId,
}: {
  prov: Provenance;
  showId: string;
}) {
  if (prov.kind === "ticket_sales") {
    const total = prov.rows.reduce((s, r) => s + r.gross, 0);
    return (
      <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/50 p-3">
        <div className="text-[11px] text-ink-500 mb-1.5">
          {prov.rows.length} ticket-sale captures · {formatMoney(total)}
        </div>
        <div className="space-y-1">
          {prov.rows.slice(0, 6).map((t, i) => (
            <div
              key={i}
              className="flex justify-between text-[11.5px] font-mono tabular text-ink-700"
            >
              <span>
                {new Date(t.capturedAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </span>
              <span>{t.qty} tix</span>
              <span>{formatMoney(t.gross)}</span>
              <span className="text-ink-400">fees {formatMoney(t.fees)}</span>
            </div>
          ))}
          {prov.rows.length > 6 && (
            <div className="text-[11px] text-ink-400 italic">
              … and {prov.rows.length - 6} more
            </div>
          )}
        </div>
      </div>
    );
  }
  if (prov.kind === "expense_rows") {
    const overrideCount = prov.rows.filter((e) => e.overrideAmount != null).length;
    return (
      <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/50 p-3">
        <div className="text-[11px] text-ink-500 mb-1.5 flex items-center justify-between">
          <span>
            {prov.rows.length} expense rows
            {prov.capped &&
              ` · raw ${formatMoney(prov.capped.raw)} → capped to ${formatMoney(prov.capped.cap)}`}
            {overrideCount > 0 && (
              <span className="ml-2 text-brand-800">
                · {overrideCount} edited from receipt
              </span>
            )}
          </span>
          <span className="text-ink-400 text-[10.5px]">
            hover a row to edit
          </span>
        </div>
        <div className="space-y-0.5">
          {prov.rows.map((e) => (
            <ExpenseRowEditor
              key={e.id}
              showId={showId}
              row={{
                id: e.id,
                category: e.category,
                description: e.description ?? null,
                amount: e.amount,
                overrideAmount: e.overrideAmount ?? null,
                overrideNote: e.overrideNote ?? null,
                overrideAt: e.overrideAt ?? null,
              }}
            />
          ))}
        </div>
      </div>
    );
  }
  if (prov.kind === "recoup_row") {
    return (
      <div className="rounded-md bg-amber-50/50 ring-1 ring-amber-200/60 p-3 text-[11.5px]">
        <div className="font-medium text-ink-800">Recoup · {prov.row.label}</div>
        <div className="text-ink-500 mt-0.5 font-mono">
          {formatMoney(prov.row.amount)} · {prov.row.category} ·{" "}
          {prov.row.status} · placement:{" "}
          {prov.insideCap ? "inside cap" : "outside cap"}
        </div>
      </div>
    );
  }
  if (prov.kind === "deal_clause") {
    return (
      <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/50 p-3 text-[11.5px]">
        <div className="text-ink-500 mb-0.5">Deal clause</div>
        <div className="font-mono text-ink-800">{prov.clause}</div>
        {prov.canonicalField && (
          <div className="text-[10.5px] text-ink-400 mt-1">
            from canonical_deals.{prov.canonicalField}
          </div>
        )}
      </div>
    );
  }
  if (prov.kind === "comps") {
    return (
      <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/50 p-3 text-[11.5px]">
        <div className="text-ink-500 mb-1">Comps counted toward gross</div>
        {prov.rows.map((c, i) => (
          <div key={i} className="font-mono tabular text-ink-700">
            {c.category} · {c.count} × {formatMoney(c.faceValue)} ={" "}
            {formatMoney(c.count * c.faceValue)}
          </div>
        ))}
      </div>
    );
  }
  if (prov.kind === "bonus") {
    return (
      <div
        className={[
          "rounded-md ring-1 p-3 text-[11.5px]",
          prov.triggered
            ? "bg-brand-50/50 ring-brand-200/60"
            : "bg-canvas-soft ring-ink-200/50",
        ].join(" ")}
      >
        <div className="font-medium text-ink-800">{prov.bonus.label}</div>
        <div className="text-ink-500 mt-0.5">{prov.reason}</div>
      </div>
    );
  }
  if (prov.kind === "computed") {
    return (
      <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/50 p-3 text-[11.5px]">
        <div className="text-ink-500">
          Computed from: {prov.from.join(" + ")}
        </div>
        <div className="font-mono text-ink-800 mt-0.5">{prov.formula}</div>
      </div>
    );
  }
  return null;
}

function prettyLineKey(k: string) {
  return k.replace(/_/g, " ");
}
