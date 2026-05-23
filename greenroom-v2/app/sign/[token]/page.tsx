/**
 * /sign/[token] — the live-link view the agent or artist manager opens.
 *
 * Same statement Mariana sees. Read-only on the math; writable per-line as
 * the recipient (party = "agent" by default — the recipient can flip to
 * "tm" for the tour manager pre-review case Diego described).
 *
 * No login wall in v1 — the token is the access control. In production
 * this would carry a JWT scoped to (showId, recipient_email).
 */

import { notFound } from "next/navigation";
import { ChevronRight, Sparkles, Mail, FileText, ScrollText } from "lucide-react";
import { getShowByLiveLinkToken } from "@/lib/v2Queries";
import { buildStatement, type SettleLine, type Provenance } from "@/lib/v2Settlement";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { PlainBadge } from "@/components/ui/badge";
import { formatMoney, formatShowDateFull } from "@/lib/format";
import { LineChip } from "@/components/v2/line-chip";

export default async function SignPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const data = await getShowByLiveLinkToken(token);
  if (!data) notFound();

  const { show, artist, venue, canonicalDeal, sendRecord, lineAgreements } = data;

  // For deal-annex sends, show the deal sheet view. For settlement sends,
  // show the provenanced statement with per-line chips for the recipient.
  if (sendRecord.kind === "deal_annex" && canonicalDeal) {
    return (
      <div className="px-6 sm:px-12 py-10 max-w-3xl mx-auto">
        <Header
          subject={`Deal annex sign-off · ${artist?.name}`}
          venue={venue?.name}
          date={show.date}
          sentTo={sendRecord.recipients}
        />
        <Card accent="brand" className="mt-6">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-ink-500" /> Structured deal
              </CardTitle>
              <CardDescription>
                The both-sides version. Please confirm each term — push back per
                term if your read differs.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <DealTermRow label="Deal type" value={canonicalDeal.dealType} />
            {canonicalDeal.guaranteeAmount != null && (
              <DealTermRow
                label="Guarantee"
                value={formatMoney(canonicalDeal.guaranteeAmount)}
              />
            )}
            {canonicalDeal.percentage != null && (
              <DealTermRow
                label="Percentage"
                value={`${(canonicalDeal.percentage * 100).toFixed(0)}% of ${canonicalDeal.percentageBasis ?? ""}`}
              />
            )}
            {canonicalDeal.expenseCap != null && (
              <DealTermRow
                label="Expense cap"
                value={formatMoney(canonicalDeal.expenseCap)}
              />
            )}
            {canonicalDeal.hospitalityCap != null && (
              <DealTermRow
                label="Hospitality cap"
                value={formatMoney(canonicalDeal.hospitalityCap)}
              />
            )}
            <DealTermRow
              label="Recoup placement"
              value={
                canonicalDeal.recoupInsideCap
                  ? "INSIDE the expense cap"
                  : "OUTSIDE the cap (off gross)"
              }
              accent="amber"
            />
            <DealTermRow
              label="Comps toward gross"
              value={canonicalDeal.compsTowardGrossPolicy.replace(/_/g, " ")}
            />
            {canonicalDeal.bonusesJson && (
              <DealTermRow
                label="Bonuses"
                value={
                  <pre className="text-[11px] font-mono leading-snug bg-canvas-soft rounded-md p-2 ring-1 ring-ink-200/40 overflow-x-auto">
                    {canonicalDeal.bonusesJson}
                  </pre>
                }
              />
            )}
          </CardContent>
        </Card>
        {canonicalDeal.dealText && (
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>Original deal text</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-[12.5px] text-ink-700 bg-canvas-soft rounded-md p-3 ring-1 ring-ink-200/40 font-mono leading-relaxed whitespace-pre-wrap">
                {canonicalDeal.dealText}
              </div>
            </CardContent>
          </Card>
        )}
        <p className="text-[11.5px] text-ink-400 mt-6">
          Sign-off and per-term pushback in the next iteration — this read-only
          surface confirms the artifact is what you received.
        </p>
      </div>
    );
  }

  // Settlement send — show the statement
  const statement = buildStatement({
    showId: show.id,
    canonicalDeal,
    ticketSales: data.ticketSales,
    expenses: data.expenses,
    comps: data.comps,
    recoups: data.recoups,
    venueCapacity: venue?.capacity,
    recordedTotalToArtist: data.settlement?.totalToArtist,
  });

  function chipFor(lineKey: string, party: "tm" | "agent" | "mariana") {
    const matches = lineAgreements
      .filter((a) => a.lineKey === lineKey && a.party === party)
      .sort((a, b) => +new Date(b.at) - +new Date(a.at));
    return matches[0]
      ? { action: matches[0].action as "agreed" | "disputed", at: matches[0].at }
      : { action: null as null | "agreed" | "disputed", at: null };
  }

  return (
    <div className="px-6 sm:px-12 py-10 max-w-4xl mx-auto">
      <Header
        subject={`Settlement sign-off · ${artist?.name}`}
        venue={venue?.name}
        date={show.date}
        sentTo={sendRecord.recipients}
      />

      {statement.recoupAmbiguity && (
        <div className="rounded-lg border border-amber-200/80 bg-amber-50/60 p-5 mt-6 flex gap-3">
          <Sparkles className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
          <div className="text-[12.5px] text-ink-700 leading-relaxed">
            The venue applied the marketing recoup of{" "}
            <span className="font-medium">
              {formatMoney(statement.recoupAmbiguity.amount)}
            </span>{" "}
            <span className="font-semibold">
              {statement.recoupAmbiguity.appliedInsideCap ? "INSIDE" : "OUTSIDE"}
            </span>{" "}
            the expense cap. If your read differs, dispute the recoup line below — the
            venue is on the hook to resolve in writing.
          </div>
        </div>
      )}

      <Card accent="brand" className="mt-6">
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-1.5">
              <ScrollText className="h-3.5 w-3.5 text-ink-500" /> Settlement statement
            </CardTitle>
            <CardDescription>
              Every line expands to its source. Per-line sign or dispute.
            </CardDescription>
          </div>
          <PlainBadge variant="sky">live link · {sendRecord.kind}</PlainBadge>
        </CardHeader>
        <CardContent className="px-0 py-0">
          {statement.lines.map((line, i) => (
            <PublicStatementRow
              key={line.key + i}
              showId={show.id}
              line={line}
              agentChip={chipFor(line.key, "agent")}
              tmChip={chipFor(line.key, "tm")}
            />
          ))}
        </CardContent>
      </Card>

      <p className="text-[11.5px] text-ink-400 mt-6">
        Live link · token <span className="font-mono">{token}</span> · sent{" "}
        {new Date(sendRecord.sentAt).toLocaleString()}
      </p>
    </div>
  );
}

function Header({
  subject,
  venue,
  date,
  sentTo,
}: {
  subject: string;
  venue: string | null | undefined;
  date: string;
  sentTo: string;
}) {
  return (
    <div className="border-b border-ink-200/60 pb-6">
      <PlainBadge variant="sky">
        <Mail className="h-3 w-3 inline mr-1" /> shared via live link
      </PlainBadge>
      <h1
        className="font-display text-[32px] font-medium text-ink-900 mt-3 leading-[1.05]"
        style={{ letterSpacing: "-0.02em" }}
      >
        {subject}
      </h1>
      <div className="text-[12.5px] text-ink-500 mt-2">
        {formatShowDateFull(date)} · {venue ?? ""} · sent to{" "}
        <span className="font-mono">{sentTo}</span>
      </div>
    </div>
  );
}

function DealTermRow({
  label,
  value,
  accent,
}: {
  label: string;
  value: React.ReactNode;
  accent?: "amber";
}) {
  return (
    <div
      className={[
        "py-2 flex items-baseline justify-between gap-3 border-b border-ink-100/60 last:border-0",
        accent === "amber" ? "bg-amber-50/30 -mx-1 px-1 rounded" : "",
      ].join(" ")}
    >
      <div className="text-[12.5px] text-ink-600">{label}</div>
      <div className="text-[13px] text-ink-900 font-mono tabular text-right">
        {value}
      </div>
    </div>
  );
}

function PublicStatementRow({
  showId,
  line,
  agentChip,
  tmChip,
}: {
  showId: string;
  line: SettleLine;
  agentChip: { action: "agreed" | "disputed" | null; at: Date | null };
  tmChip: { action: "agreed" | "disputed" | null; at: Date | null };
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
            <PublicProvBlock key={i} prov={p} />
          ))}
        </div>
      </details>

      {!isSubtotal && (
        <div className="pl-7 pb-3 flex items-center gap-2 flex-wrap">
          <LineChip
            showId={showId}
            lineKey={line.key}
            amount={line.value}
            party="agent"
            existingAction={agentChip.action}
            at={agentChip.at}
          />
          <LineChip
            showId={showId}
            lineKey={line.key}
            amount={line.value}
            party="tm"
            existingAction={tmChip.action}
            at={tmChip.at}
          />
        </div>
      )}
    </div>
  );
}

function PublicProvBlock({ prov }: { prov: Provenance }) {
  // Reuse the same provenance shape as the venue side — the artifact is the
  // same artifact. (Kept short here; the venue page has the rich version.)
  if (prov.kind === "ticket_sales") {
    const total = prov.rows.reduce((s, r) => s + r.gross, 0);
    return (
      <div className="text-[11.5px] text-ink-500 font-mono">
        {prov.rows.length} ticket-sale captures · {formatMoney(total)}
      </div>
    );
  }
  if (prov.kind === "expense_rows") {
    return (
      <div className="text-[11.5px] text-ink-500 font-mono">
        {prov.rows.length} expense rows
        {prov.capped &&
          ` · raw ${formatMoney(prov.capped.raw)} → capped to ${formatMoney(prov.capped.cap)}`}
      </div>
    );
  }
  if (prov.kind === "recoup_row") {
    return (
      <div className="text-[11.5px] text-ink-700 font-mono">
        recoup · {prov.row.label} · {formatMoney(prov.row.amount)} ·{" "}
        {prov.insideCap ? "inside cap" : "outside cap"}
      </div>
    );
  }
  if (prov.kind === "deal_clause") {
    return (
      <div className="text-[11.5px] text-ink-700 font-mono">
        deal clause · {prov.clause}
      </div>
    );
  }
  if (prov.kind === "bonus") {
    return (
      <div className="text-[11.5px] text-ink-700 font-mono">
        bonus · {prov.bonus.label} · {prov.triggered ? "triggered" : "not triggered"}
      </div>
    );
  }
  if (prov.kind === "computed") {
    return (
      <div className="text-[11.5px] text-ink-700 font-mono">
        computed · {prov.formula}
      </div>
    );
  }
  return null;
}
