"use server";

/**
 * Server actions for v2 surfaces.
 *
 * Every write is venue-scoped via getCurrentVenueId(); we never trust a
 * client-supplied venue_id.
 */

import { db } from "@/db";
import {
  canonicalDeals,
  settlementLineAgreements,
  signoffSends,
  recoupDecisions,
  settlementSignoffs,
  artists,
  agents,
  shows,
  venues,
  users,
  ticketSales,
  expenses,
  comps,
  settlements,
} from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { buildStatement } from "./v2Settlement";
import type { Recoup } from "@/db/schema";
import { revalidatePath } from "next/cache";
import { randomBytes } from "crypto";
import { getCurrentUserId, getCurrentVenueId } from "./v2Queries";
import { EXPENSE_CATEGORIES } from "./v2Constants";

function id(prefix: string) {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

type CanonicalDealStatus =
  | "draft"
  | "sent_for_signoff"
  | "acknowledged"
  | "active"
  | "settlement_drafted"
  | "awaiting_signoffs"
  | "settled";

/** Upsert the canonical deal (the structured "annex" Mariana enters). */
export async function upsertCanonicalDeal(input: {
  showId: string;
  dealType: "flat" | "percentage_of_gross" | "percentage_of_net" | "vs" | "door";
  guaranteeAmount?: number | null;
  percentage?: number | null;
  percentageBasis?: "gross" | "net" | null;
  expenseCap?: number | null;
  hospitalityCap?: number | null;
  capsJson?: string | null;
  recoupsPlannedJson?: string | null;
  recoupInsideCap?: boolean;
  compsTowardGrossPolicy?: "none" | "sponsor_promo" | "all_non_artist_gl";
  bonusesJson?: string | null;
  dealText?: string | null;
  agencySpocName?: string | null;
  agencySpocEmail?: string | null;
  status?: CanonicalDealStatus;
}) {
  const venueId = await getCurrentVenueId();
  const userId = await getCurrentUserId();
  const now = new Date();

  const existing = await db
    .select()
    .from(canonicalDeals)
    .where(eq(canonicalDeals.showId, input.showId))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(canonicalDeals)
      .set({
        dealType: input.dealType,
        guaranteeAmount: input.guaranteeAmount ?? null,
        percentage: input.percentage ?? null,
        percentageBasis: input.percentageBasis ?? null,
        expenseCap: input.expenseCap ?? null,
        hospitalityCap: input.hospitalityCap ?? null,
        capsJson: input.capsJson ?? null,
        recoupsPlannedJson: input.recoupsPlannedJson ?? null,
        recoupInsideCap: input.recoupInsideCap ?? true,
        compsTowardGrossPolicy: input.compsTowardGrossPolicy ?? "none",
        bonusesJson: input.bonusesJson ?? null,
        dealText: input.dealText ?? null,
        agencySpocName: input.agencySpocName ?? null,
        agencySpocEmail: input.agencySpocEmail ?? null,
        status: input.status ?? existing[0].status,
      })
      .where(eq(canonicalDeals.showId, input.showId));
  } else {
    await db.insert(canonicalDeals).values({
      id: id("cdeal"),
      showId: input.showId,
      venueId,
      dealType: input.dealType,
      guaranteeAmount: input.guaranteeAmount ?? null,
      percentage: input.percentage ?? null,
      percentageBasis: input.percentageBasis ?? null,
      expenseCap: input.expenseCap ?? null,
      hospitalityCap: input.hospitalityCap ?? null,
      capsJson: input.capsJson ?? null,
      recoupsPlannedJson: input.recoupsPlannedJson ?? null,
      recoupInsideCap: input.recoupInsideCap ?? true,
      recoupDecisionSource: "default",
      compsTowardGrossPolicy: input.compsTowardGrossPolicy ?? "none",
      bonusesJson: input.bonusesJson ?? null,
      dealText: input.dealText ?? null,
      agencySpocName: input.agencySpocName ?? null,
      agencySpocEmail: input.agencySpocEmail ?? null,
      enteredByUserId: userId,
      enteredAt: now,
      status: input.status ?? "draft",
    });
  }

  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/**
 * Generate the settlement: materialize the 3 sign-off rows (agency / venue GM
 * / band) and move the canonical deal into "settlement_drafted". The settle
 * page reads these rows as the lifecycle state.
 *
 * Idempotent: re-running just resets pending sign-offs that haven't been
 * signed yet so the user can re-trigger after edits.
 */
export async function generateSettlement(input: { showId: string }) {
  const venueId = await getCurrentVenueId();
  const now = new Date();

  // Pull the parties' names/emails from existing rows so the booker doesn't
  // have to retype. Agency from canonical_deal.agency_spoc_*, GM from
  // users.role='gm', band from artists.manager_email.
  const cdRows = await db
    .select()
    .from(canonicalDeals)
    .where(eq(canonicalDeals.showId, input.showId))
    .limit(1);
  if (cdRows.length === 0) {
    throw new Error("No canonical deal for show — enter the deal annex first.");
  }
  const cd = cdRows[0];

  const showRow = await db
    .select({ id: shows.id, artistId: shows.artistId, venueId: shows.venueId })
    .from(shows)
    .where(eq(shows.id, input.showId))
    .limit(1);
  const artistRow = showRow[0]?.artistId
    ? await db
        .select()
        .from(artists)
        .where(eq(artists.id, showRow[0].artistId))
        .limit(1)
    : [];
  const agentRow = artistRow[0]?.agentId
    ? await db
        .select()
        .from(agents)
        .where(eq(agents.id, artistRow[0].agentId))
        .limit(1)
    : [];
  const gmRow = await db
    .select()
    .from(users)
    .where(and(eq(users.venueId, venueId), eq(users.role, "gm")))
    .limit(1);
  const venueRow = await db
    .select()
    .from(venues)
    .where(eq(venues.id, venueId))
    .limit(1);

  // Define the 3 expected parties for this show
  const parties: Array<{
    party: "agency" | "venue_gm" | "band";
    partyName: string | null;
    partyEmail: string | null;
  }> = [
    {
      party: "agency",
      partyName: cd.agencySpocName ?? agentRow[0]?.name ?? null,
      partyEmail: cd.agencySpocEmail ?? agentRow[0]?.email ?? null,
    },
    {
      party: "venue_gm",
      partyName: gmRow[0]?.name ?? `GM · ${venueRow[0]?.name ?? "venue"}`,
      partyEmail: gmRow[0]?.email ?? null,
    },
    {
      party: "band",
      partyName: artistRow[0]?.name
        ? `${artistRow[0].name} (band / management)`
        : null,
      partyEmail: artistRow[0]?.managerEmail ?? null,
    },
  ];

  for (const p of parties) {
    const existing = await db
      .select()
      .from(settlementSignoffs)
      .where(
        and(
          eq(settlementSignoffs.showId, input.showId),
          eq(settlementSignoffs.party, p.party),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      await db.insert(settlementSignoffs).values({
        id: id("sso"),
        showId: input.showId,
        venueId,
        party: p.party,
        partyName: p.partyName,
        partyEmail: p.partyEmail,
        status: "pending",
        createdAt: now,
      });
    } else if (existing[0].status !== "signed") {
      // refresh names if SPOC was updated, but keep status alone
      await db
        .update(settlementSignoffs)
        .set({ partyName: p.partyName, partyEmail: p.partyEmail })
        .where(eq(settlementSignoffs.id, existing[0].id));
    }
  }

  await db
    .update(canonicalDeals)
    .set({ status: "settlement_drafted" })
    .where(eq(canonicalDeals.showId, input.showId));

  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/**
 * Add a manually-entered expense from the show detail page. Used on the final
 * day once receipts are in. POS-fed `ticketing` rows cannot be added this way
 * — they only arrive via the box-office integration.
 */
export async function addExpense(input: {
  showId: string;
  category: (typeof EXPENSE_CATEGORIES)[number]["value"];
  amount: number;
  description?: string | null;
  absorbedByVenue?: boolean;
}) {
  const allowed = EXPENSE_CATEGORIES.map((c) => c.value) as readonly string[];
  if (!allowed.includes(input.category)) {
    throw new Error(`Category "${input.category}" is not user-addable.`);
  }
  if (!Number.isFinite(input.amount) || input.amount < 0) {
    throw new Error("Amount must be a non-negative number.");
  }
  const userId = await getCurrentUserId();
  await db.insert(expenses).values({
    id: id("exp"),
    showId: input.showId,
    category: input.category,
    amount: input.amount,
    description: input.description?.trim() ? input.description.trim() : null,
    approved: true,
    absorbedByVenue: input.absorbedByVenue ?? false,
    enteredByUserId: userId,
    enteredAt: new Date(),
  });
  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/**
 * Edit an existing expense in place (amount + description + absorbed flag).
 * POS-fed `ticketing` rows are guarded — those can only be corrected via the
 * narrower `overrideExpense` receipt-override path.
 */
export async function updateExpense(input: {
  showId: string;
  expenseId: string;
  amount: number;
  description?: string | null;
  absorbedByVenue?: boolean;
}) {
  if (!Number.isFinite(input.amount) || input.amount < 0) {
    throw new Error("Amount must be a non-negative number.");
  }
  const row = await db
    .select({ category: expenses.category })
    .from(expenses)
    .where(eq(expenses.id, input.expenseId))
    .limit(1);
  if (row.length === 0) throw new Error("Expense not found.");
  if (row[0].category === "ticketing") {
    throw new Error("Ticketing expenses are POS-fed and cannot be edited here.");
  }
  await db
    .update(expenses)
    .set({
      amount: input.amount,
      description: input.description?.trim() ? input.description.trim() : null,
      absorbedByVenue: input.absorbedByVenue ?? false,
    })
    .where(eq(expenses.id, input.expenseId));
  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/** Delete an expense. POS-fed `ticketing` rows are not deletable from the UI. */
export async function deleteExpense(input: { showId: string; expenseId: string }) {
  const row = await db
    .select({ category: expenses.category })
    .from(expenses)
    .where(eq(expenses.id, input.expenseId))
    .limit(1);
  if (row.length === 0) return;
  if (row[0].category === "ticketing") {
    throw new Error("Ticketing expenses are POS-fed and cannot be deleted.");
  }
  await db.delete(expenses).where(eq(expenses.id, input.expenseId));
  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/**
 * Override an expense amount with the receipt actual. Original amount is
 * preserved on the row for the audit trail; the settlement engine reads
 * override_amount when present.
 */
export async function overrideExpense(input: {
  showId: string;
  expenseId: string;
  amount: number | null; // null = clear the override, go back to POS value
  note?: string;
}) {
  const userId = await getCurrentUserId();
  await db
    .update(expenses)
    .set({
      overrideAmount: input.amount,
      overrideNote: input.note ?? null,
      overrideByUserId: input.amount == null ? null : userId,
      overrideAt: input.amount == null ? null : new Date(),
    })
    .where(eq(expenses.id, input.expenseId));
  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/**
 * Map the party signing at the top level to its line-chip party so the
 * audit trail at the bottom of /settle reflects the rolled-up agreement.
 *
 *   agency   → "agent"    (agent SPOC signs on behalf of the agency)
 *   venue_gm → "mariana"  (the GM signs on behalf of the venue side;
 *                          "mariana" is the line-chip enum's venue party)
 *   band     → "tm"       (band/management; "tm" is the line-chip enum's band party)
 */
const PARTY_TO_LINE_PARTY: Record<
  "agency" | "venue_gm" | "band",
  "agent" | "mariana" | "tm"
> = {
  agency: "agent",
  venue_gm: "mariana",
  band: "tm",
};

/**
 * Record a per-party settlement sign-off (agency / venue_gm / band).
 *
 * Top-down sync model:
 *   - signed:    the party agrees with the report as a whole. We materialize a
 *                line-level "agreed" event for every settlement line for the
 *                mapped line-chip party so the audit trail and the in-line
 *                chips reflect the roll-up.
 *   - disputed:  the dispute_note holds the prose explanation. Existing
 *                per-line "disputed" flags are left intact as evidence; we
 *                don't auto-stamp every line as disputed (that would hide
 *                which specific lines triggered the dispute).
 *
 * Bottom-up: per-line disputes show up in the audit trail but do not block
 * a top-level party from signing — the dispute_note captures their reading.
 *
 * Once all 3 parties are signed, canonical_deals.status flips to "settled".
 */
export async function recordSettlementSignoff(input: {
  showId: string;
  party: "agency" | "venue_gm" | "band";
  action: "signed" | "disputed";
  note?: string;
}) {
  const venueId = await getCurrentVenueId();
  const now = new Date();

  const rows = await db
    .select()
    .from(settlementSignoffs)
    .where(
      and(
        eq(settlementSignoffs.showId, input.showId),
        eq(settlementSignoffs.party, input.party),
      ),
    )
    .limit(1);
  if (rows.length === 0) {
    throw new Error("No signoff row exists for this party — generate settlement first.");
  }

  await db
    .update(settlementSignoffs)
    .set({
      status: input.action,
      signedAt: input.action === "signed" ? now : null,
      disputeNote: input.action === "disputed" ? input.note ?? null : null,
    })
    .where(eq(settlementSignoffs.id, rows[0].id));

  // Top-down sync: when SIGNED, stamp every line for the mapped line-chip party
  if (input.action === "signed") {
    await stampLineAgreementsForParty({
      showId: input.showId,
      venueId,
      lineParty: PARTY_TO_LINE_PARTY[input.party],
      at: now,
    });
  }

  // Recompute aggregate status
  const all = await db
    .select()
    .from(settlementSignoffs)
    .where(eq(settlementSignoffs.showId, input.showId));
  const anyDispute = all.some((r) => r.status === "disputed");
  const allSigned = all.length >= 3 && all.every((r) => r.status === "signed");
  const aggregate: CanonicalDealStatus = allSigned
    ? "settled"
    : anyDispute
      ? "awaiting_signoffs"
      : "awaiting_signoffs";
  await db
    .update(canonicalDeals)
    .set({ status: aggregate })
    .where(eq(canonicalDeals.showId, input.showId));

  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/**
 * Helper: materialize per-line "agreed" events for every settlement line
 * for the given line-chip party. Skips lines that already carry a more
 * recent dispute for the same party (we don't quietly overwrite an
 * explicit line-level dispute even if the top-level signs).
 */
async function stampLineAgreementsForParty(args: {
  showId: string;
  venueId: string;
  lineParty: "agent" | "mariana" | "tm";
  at: Date;
}) {
  // Rebuild the statement so we know the line keys + amounts at sign time.
  const cd = (
    await db
      .select()
      .from(canonicalDeals)
      .where(eq(canonicalDeals.showId, args.showId))
      .limit(1)
  )[0];
  if (!cd) return;

  const [ts, ex, cs, settlement] = await Promise.all([
    db
      .select()
      .from(ticketSales)
      .where(eq(ticketSales.showId, args.showId)),
    db.select().from(expenses).where(eq(expenses.showId, args.showId)),
    db.select().from(comps).where(eq(comps.showId, args.showId)),
    db.select().from(settlements).where(eq(settlements.showId, args.showId)).limit(1),
  ]);

  let actuals: Recoup[] = [];
  if (settlement[0]?.recoupsJson) {
    try {
      const v = JSON.parse(settlement[0].recoupsJson);
      if (Array.isArray(v)) actuals = v;
    } catch {}
  }
  const venueRow = await db
    .select({ capacity: venues.capacity })
    .from(venues)
    .where(eq(venues.id, args.venueId))
    .limit(1);

  const statement = buildStatement({
    showId: args.showId,
    canonicalDeal: cd,
    ticketSales: ts,
    expenses: ex,
    comps: cs,
    recoups: actuals,
    venueCapacity: venueRow[0]?.capacity,
  });

  // Existing latest agreement per (lineKey, party)
  const existing = await db
    .select()
    .from(settlementLineAgreements)
    .where(
      and(
        eq(settlementLineAgreements.showId, args.showId),
        eq(settlementLineAgreements.party, args.lineParty),
      ),
    );
  const latestByKey = new Map<string, (typeof existing)[number]>();
  for (const r of existing) {
    const prev = latestByKey.get(r.lineKey);
    if (!prev || +new Date(r.at) > +new Date(prev.at)) latestByKey.set(r.lineKey, r);
  }

  const insertRows = [];
  for (const line of statement.lines) {
    const prev = latestByKey.get(line.key);
    // Skip if there's already a more recent agreed event — idempotent.
    if (prev && prev.action === "agreed") continue;
    // Skip if there's an explicit dispute on this line for this party — don't
    // silently overwrite line-level disputes.
    if (prev && prev.action === "disputed") continue;
    insertRows.push({
      id: id("agr"),
      showId: args.showId,
      venueId: args.venueId,
      lineKey: line.key,
      party: args.lineParty,
      action: "agreed" as const,
      amount: line.value,
      note: `Rolled up from top-level ${args.lineParty} sign-off`,
      at: args.at,
    });
  }
  if (insertRows.length > 0) {
    await db.insert(settlementLineAgreements).values(insertRows);
  }
}

/** Override the recoup placement (inside ↔ outside cap) and persist a decision.
 *
 *  The placement now lives per-recoup inside `recoups_planned_json` — flipping
 *  the legacy `recoupInsideCap` flag alone would no-op since the engine reads
 *  the structured array. We find the matching row by label (or by being the
 *  primary recoup if no label matches) and flip its `insideCap`.
 */
export async function overrideRecoupPlacement(input: {
  showId: string;
  insideCap: boolean;
  recoupLabel: string;
  recoupAmount: number;
  source: "default" | "override" | "resolved-with-agent";
  note?: string;
}) {
  const venueId = await getCurrentVenueId();
  const userId = await getCurrentUserId();
  const now = new Date();

  // Read current planned recoups, flip the matching row.
  const cdRows = await db
    .select()
    .from(canonicalDeals)
    .where(eq(canonicalDeals.showId, input.showId))
    .limit(1);
  const cd = cdRows[0];

  let nextRecoupsJson: string | null = cd?.recoupsPlannedJson ?? null;
  if (cd?.recoupsPlannedJson) {
    try {
      const parsed = JSON.parse(cd.recoupsPlannedJson);
      if (Array.isArray(parsed)) {
        // Match by label first, fall back to first marketing row, then first non-zero row.
        let idx = parsed.findIndex(
          (r: { label?: string }) => r.label === input.recoupLabel,
        );
        if (idx < 0)
          idx = parsed.findIndex(
            (r: { category?: string }) => r.category === "marketing",
          );
        if (idx < 0) idx = parsed.findIndex((r: { amount?: number }) => (r.amount ?? 0) > 0);
        if (idx >= 0) {
          parsed[idx] = { ...parsed[idx], insideCap: input.insideCap };
          nextRecoupsJson = JSON.stringify(parsed);
        }
      }
    } catch {
      // Malformed JSON — keep as-is
    }
  }

  await db
    .update(canonicalDeals)
    .set({
      recoupsPlannedJson: nextRecoupsJson,
      recoupInsideCap: input.insideCap,
      recoupDecisionSource: input.source,
    })
    .where(eq(canonicalDeals.showId, input.showId));

  await db.insert(recoupDecisions).values({
    id: id("rdec"),
    showId: input.showId,
    venueId,
    recoupLabel: input.recoupLabel,
    recoupAmount: input.recoupAmount,
    appliedInsideCap: input.insideCap,
    source: input.source,
    decidedByUserId: userId,
    decidedAt: now,
    note: input.note ?? null,
  });

  revalidatePath(`/shows/${input.showId}`);
  revalidatePath(`/shows/${input.showId}/settle`);
}

/** Per-line agree/dispute event (immutable). */
export async function recordLineAgreement(input: {
  showId: string;
  lineKey: string;
  party: "tm" | "agent" | "mariana";
  action: "agreed" | "disputed";
  amount?: number;
  note?: string;
}) {
  const venueId = await getCurrentVenueId();
  await db.insert(settlementLineAgreements).values({
    id: id("agr"),
    showId: input.showId,
    venueId,
    lineKey: input.lineKey,
    party: input.party,
    action: input.action,
    amount: input.amount ?? null,
    note: input.note ?? null,
    at: new Date(),
  });
  revalidatePath(`/shows/${input.showId}/settle`);
}

/** Record a sign-off send (deal annex or settlement). Returns the token. */
export async function sendForSignoff(input: {
  showId: string;
  kind: "deal_annex" | "settlement";
  recipients: string[];
  subject: string;
  body: string;
}) {
  const venueId = await getCurrentVenueId();
  const userId = await getCurrentUserId();
  const token = randomBytes(10).toString("base64url");
  await db.insert(signoffSends).values({
    id: id("send"),
    showId: input.showId,
    venueId,
    kind: input.kind,
    recipients: input.recipients.filter(Boolean).join(","),
    subject: input.subject,
    body: input.body,
    liveLinkToken: token,
    sentAt: new Date(),
    sentByUserId: userId,
  });
  if (input.kind === "deal_annex") {
    await db
      .update(canonicalDeals)
      .set({ status: "sent_for_signoff" })
      .where(eq(canonicalDeals.showId, input.showId));
  }
  revalidatePath(`/shows/${input.showId}/settle`);
  revalidatePath(`/shows/${input.showId}/deal-annex`);
  return token;
}
