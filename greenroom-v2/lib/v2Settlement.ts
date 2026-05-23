/**
 * v2 settlement engine — provenanced single-statement compute.
 *
 * Builds a line-by-line statement for a show, with per-line provenance, the
 * recoup-ambiguity flag, and the deltas for both inside-cap and outside-cap
 * reads (so the UI banner can show "if you flipped it, here's the gap").
 *
 * Reads:
 *   - canonical_deals row, including the new structured fields:
 *       caps_json            — array of { category, amount, note? }
 *       recoups_planned_json — array of { id, category, label, amount, insideCap }
 *     Legacy fields (expense_cap, hospitality_cap, recoup_inside_cap) are
 *     used as fallbacks when the structured columns are not yet populated.
 *   - ticket_sales, expenses, comps, recoups (settlement-side actuals)
 *
 * All inputs are pure data; the function is venue-agnostic. Callers scope
 * by venue_id before calling.
 */

import type {
  CanonicalDeal,
  CapRow,
  Expense,
  PlannedRecoup,
  TicketSale,
  Comp,
  Recoup,
  Bonus,
} from "@/db/schema";

export type LineKey =
  | "gross_box_office"
  | "fees"
  | "marketing_recoup_off_gross"
  | "recoups_off_gross"
  | "expenses_capped"
  | "net_for_split"
  | "percentage_applied"
  | "guarantee_chosen"
  | "bonuses"
  | "total_to_artist";

export type Provenance =
  | { kind: "ticket_sales"; rows: TicketSale[] }
  | {
      kind: "expense_rows";
      rows: Expense[];
      capped?: { cap: number; raw: number };
      perCategoryCaps?: { category: string; cap: number; raw: number }[];
    }
  | { kind: "recoup_row"; row: { label: string; amount: number; category: string; status?: string }; insideCap: boolean }
  | { kind: "deal_clause"; clause: string; canonicalField?: string }
  | { kind: "comps"; rows: Comp[] }
  | { kind: "bonus"; bonus: Bonus; triggered: boolean; reason: string }
  | { kind: "computed"; from: LineKey[]; formula: string };

export type SettleLine = {
  key: LineKey;
  label: string;
  value: number; // signed: negative for deductions
  sign: "add" | "subtract" | "multiplier" | "final" | "subtotal";
  note?: string;
  provenance: Provenance[];
  ambiguous?: boolean;
};

export type RecoupForCompute = {
  id: string;
  category: string;
  label: string;
  amount: number;
  insideCap: boolean;
  status?: string;
};

export type SettleStatement = {
  showId: string;
  canonicalDealPresent: boolean;
  dealType: string | null;
  lines: SettleLine[];
  totalToArtist: number;
  totalToArtistAlternate: number | null; // the other recoup-placement read
  recoupAmbiguity: {
    label: string;
    amount: number;
    appliedInsideCap: boolean;
    insideCapTotal: number;
    outsideCapTotal: number;
    gap: number;
    source: string; // 'default' | 'override' | 'resolved-with-agent'
  } | null;
  comparisonRecorded: number | null;
};

function parseBonuses(json: string | null | undefined): Bonus[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function parseCaps(json: string | null | undefined): CapRow[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function parsePlannedRecoups(json: string | null | undefined): PlannedRecoup[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Resolve which recoup list to use: planned (from canonical deal) wins,
 *  with the post-show actuals as fallback when planned is empty. */
function resolveRecoups(
  cd: CanonicalDeal,
  actuals: Recoup[],
): RecoupForCompute[] {
  const planned = parsePlannedRecoups(cd.recoupsPlannedJson);
  if (planned.length > 0) {
    return planned.map((p) => ({ ...p }));
  }
  // Legacy path — actuals from settlements.recoupsJson with a global insideCap flag
  return actuals
    .filter((r) => r.status !== "withdrawn")
    .map((r) => ({
      id: r.id,
      category: r.category,
      label: r.label,
      amount: r.amount,
      insideCap: cd.recoupInsideCap,
      status: r.status,
    }));
}

/** Resolve caps: structured capsJson wins, else fall back to legacy single cols. */
function resolveCaps(cd: CanonicalDeal): CapRow[] {
  const structured = parseCaps(cd.capsJson);
  if (structured.length > 0) return structured;
  const fallback: CapRow[] = [];
  if (cd.expenseCap != null) fallback.push({ category: "all", amount: cd.expenseCap });
  if (cd.hospitalityCap != null)
    fallback.push({ category: "hospitality", amount: cd.hospitalityCap });
  return fallback;
}

type ExpensesAfterCaps = {
  capped: number;
  raw: number;
  perCategory: { category: string; cap: number; raw: number; after: number }[];
  globalCap: number | null;
};

/**
 * Apply per-category caps first, then the global "all" cap on top.
 * Returns the capped total + provenance.
 */
function applyCaps(
  byCategory: Record<string, number>,
  caps: CapRow[],
): ExpensesAfterCaps {
  const raw = Object.values(byCategory).reduce((s, v) => s + v, 0);
  const adjusted: Record<string, number> = { ...byCategory };
  const perCategory: ExpensesAfterCaps["perCategory"] = [];

  for (const c of caps) {
    if (c.category === "all") continue;
    if (adjusted[c.category] == null) continue;
    const rawC = byCategory[c.category];
    const afterC = Math.min(rawC, c.amount);
    adjusted[c.category] = afterC;
    if (rawC > c.amount) {
      perCategory.push({ category: c.category, cap: c.amount, raw: rawC, after: afterC });
    }
  }

  let total = Object.values(adjusted).reduce((s, v) => s + v, 0);
  const globalCap = caps.find((c) => c.category === "all")?.amount ?? null;
  if (globalCap != null) total = Math.min(total, globalCap);

  return { capped: total, raw, perCategory, globalCap };
}

/**
 * Core math: compute the final artist payout for a chosen recoup placement.
 * `forcePlacement` is used twice — once with each side's "preferred" — so the
 * banner can show the gap between inside-and-outside-cap reads.
 */
function totalForPlacement(args: {
  gross: number;
  fees: number;
  expensesByCategory: Record<string, number>;
  caps: CapRow[];
  recoups: RecoupForCompute[];
  /** Optional override: force all recoups to this placement. */
  forcePlacement?: "inside" | "outside";
  deal: CanonicalDeal;
  bonusTotal: number;
  compAddon: number;
}): number {
  const { gross, fees, expensesByCategory, caps, recoups, deal, bonusTotal, compAddon } =
    args;

  const insideRecoups = recoups.filter((r) =>
    args.forcePlacement === "inside"
      ? true
      : args.forcePlacement === "outside"
        ? false
        : r.insideCap,
  );
  const outsideRecoups = recoups.filter((r) =>
    args.forcePlacement === "inside"
      ? false
      : args.forcePlacement === "outside"
        ? true
        : !r.insideCap,
  );

  const insideRecoupSum = insideRecoups.reduce((s, r) => s + r.amount, 0);
  const outsideRecoupSum = outsideRecoups.reduce((s, r) => s + r.amount, 0);

  // Bundle inside-cap recoups into a synthetic "_recoup" category that the
  // global cap applies to alongside the rest of the expenses.
  const byCategoryWithInside = { ...expensesByCategory };
  if (insideRecoupSum > 0)
    byCategoryWithInside["_recoup"] = (byCategoryWithInside["_recoup"] ?? 0) + insideRecoupSum;

  const { capped: cappedExpenses } = applyCaps(byCategoryWithInside, caps);

  const grossForPct = gross + compAddon;
  const net = gross - fees - outsideRecoupSum - cappedExpenses;
  const netForPct = grossForPct - fees - outsideRecoupSum - cappedExpenses;

  let base = 0;
  if (deal.dealType === "flat") {
    base = deal.guaranteeAmount ?? 0;
  } else if (deal.dealType === "percentage_of_gross") {
    base = (deal.percentage ?? 0) * grossForPct;
  } else if (deal.dealType === "percentage_of_net") {
    base = (deal.percentage ?? 0) * netForPct;
  } else if (deal.dealType === "vs") {
    const b = deal.percentageBasis === "net" ? netForPct : grossForPct;
    base = Math.max(deal.guaranteeAmount ?? 0, (deal.percentage ?? 0) * b);
  } else if (deal.dealType === "door") {
    base = net;
  }
  return base + bonusTotal;
}

export function buildStatement(input: {
  showId: string;
  canonicalDeal: CanonicalDeal | null;
  ticketSales: TicketSale[];
  expenses: Expense[];
  comps: Comp[];
  recoups: Recoup[];
  venueCapacity?: number;
  recordedTotalToArtist?: number | null;
}): SettleStatement {
  const {
    showId,
    canonicalDeal: cd,
    ticketSales,
    expenses,
    comps,
    recoups: actualRecoups,
    venueCapacity,
    recordedTotalToArtist,
  } = input;

  const gross = ticketSales.reduce((s, t) => s + t.gross, 0);
  const fees = ticketSales.reduce((s, t) => s + t.fees, 0);
  const qty = ticketSales.reduce((s, t) => s + (t.qty ?? 0), 0);
  const compAddon = comps
    .filter((c) => c.countsTowardGross)
    .reduce((s, c) => s + c.count * c.faceValue, 0);

  const deductibleExpenses = expenses.filter(
    (e) => e.approved && !e.absorbedByVenue,
  );
  // Use overrideAmount when present (receipt-based correction) — original
  // amount is kept on the row for provenance.
  const effectiveAmount = (e: Expense) =>
    e.overrideAmount != null ? e.overrideAmount : e.amount;
  const expensesByCategory = deductibleExpenses.reduce<Record<string, number>>(
    (acc, e) => {
      acc[e.category] = (acc[e.category] ?? 0) + effectiveAmount(e);
      return acc;
    },
    {},
  );

  if (!cd) {
    return {
      showId,
      canonicalDealPresent: false,
      dealType: null,
      lines: [],
      totalToArtist: 0,
      totalToArtistAlternate: null,
      recoupAmbiguity: null,
      comparisonRecorded: recordedTotalToArtist ?? null,
    };
  }

  const caps = resolveCaps(cd);
  const recoupsForCompute = resolveRecoups(cd, actualRecoups);

  // ---- bonuses ----
  const bonuses = parseBonuses(cd.bonusesJson);
  const grossForPct = gross + compAddon;
  const bonusLines: { line: SettleLine; amount: number }[] = [];
  let ratchetPct: number | null = null;
  for (const b of bonuses) {
    if (b.type === "gross_threshold") {
      const trig = grossForPct >= b.threshold;
      bonusLines.push({
        amount: trig ? b.amount : 0,
        line: {
          key: "bonuses",
          label: `Bonus: ${b.label}`,
          value: trig ? b.amount : 0,
          sign: "add",
          note: trig
            ? `Triggered — gross $${grossForPct.toLocaleString()} ≥ $${b.threshold.toLocaleString()}`
            : `Not triggered — gross $${grossForPct.toLocaleString()} < $${b.threshold.toLocaleString()}`,
          provenance: [{ kind: "bonus", bonus: b, triggered: trig, reason: "gross check" }],
        },
      });
    } else if (b.type === "sellout") {
      const trig = !!venueCapacity && qty >= 0.95 * venueCapacity;
      bonusLines.push({
        amount: trig ? b.amount : 0,
        line: {
          key: "bonuses",
          label: `Bonus: ${b.label}`,
          value: trig ? b.amount : 0,
          sign: "add",
          note: trig
            ? `Triggered — ${qty}/${venueCapacity} sold (≥95% sellout)`
            : `Not triggered — ${qty}/${venueCapacity ?? "?"} sold`,
          provenance: [{ kind: "bonus", bonus: b, triggered: trig, reason: "sellout check" }],
        },
      });
    } else if (b.type === "attendance_threshold") {
      const trig = qty >= b.threshold;
      bonusLines.push({
        amount: trig ? b.amount : 0,
        line: {
          key: "bonuses",
          label: `Bonus: ${b.label}`,
          value: trig ? b.amount : 0,
          sign: "add",
          note: trig
            ? `Triggered — ${qty} tickets ≥ ${b.threshold}`
            : `Not triggered — ${qty} < ${b.threshold}`,
          provenance: [{ kind: "bonus", bonus: b, triggered: trig, reason: "attendance check" }],
        },
      });
    } else if (b.type === "tier_ratchet") {
      const frac = venueCapacity ? qty / venueCapacity : 0;
      for (const t of b.tiers) {
        if (frac >= t.from && (t.to == null || frac < t.to)) ratchetPct = t.percentage;
      }
    }
  }
  const bonusTotal = bonusLines.reduce((s, x) => s + x.amount, 0);

  // ---- compute both placements so the banner can show the gap ----
  const insideTotal = totalForPlacement({
    gross,
    fees,
    expensesByCategory,
    caps,
    recoups: recoupsForCompute,
    forcePlacement: "inside",
    deal: cd,
    bonusTotal,
    compAddon,
  });
  const outsideTotal = totalForPlacement({
    gross,
    fees,
    expensesByCategory,
    caps,
    recoups: recoupsForCompute,
    forcePlacement: "outside",
    deal: cd,
    bonusTotal,
    compAddon,
  });

  // ---- build active line list using each recoup's own placement ----
  const insideRecoups = recoupsForCompute.filter((r) => r.insideCap);
  const outsideRecoups = recoupsForCompute.filter((r) => !r.insideCap);
  const insideRecoupSum = insideRecoups.reduce((s, r) => s + r.amount, 0);
  const outsideRecoupSum = outsideRecoups.reduce((s, r) => s + r.amount, 0);

  const byCategoryWithInside = { ...expensesByCategory };
  if (insideRecoupSum > 0)
    byCategoryWithInside["_recoup"] =
      (byCategoryWithInside["_recoup"] ?? 0) + insideRecoupSum;

  const { capped: cappedExpenses, raw: rawDeductible, perCategory, globalCap } =
    applyCaps(byCategoryWithInside, caps);

  const net = gross - fees - outsideRecoupSum - cappedExpenses;
  const netForPct = grossForPct - fees - outsideRecoupSum - cappedExpenses;

  const lines: SettleLine[] = [];

  lines.push({
    key: "gross_box_office",
    label: "Gross box office",
    value: gross,
    sign: "add",
    provenance: [
      { kind: "ticket_sales", rows: ticketSales },
      ...(compAddon > 0
        ? [
            {
              kind: "comps" as const,
              rows: comps.filter((c) => c.countsTowardGross),
            },
          ]
        : []),
    ],
    note:
      compAddon > 0
        ? `Includes $${compAddon.toLocaleString()} of comps counted toward gross (policy: ${cd.compsTowardGrossPolicy})`
        : undefined,
  });

  lines.push({
    key: "fees",
    label: "Less platform + CC fees",
    value: -fees,
    sign: "subtract",
    provenance: [{ kind: "ticket_sales", rows: ticketSales }],
  });

  // Off-gross recoups (each one as its own line)
  if (outsideRecoupSum > 0) {
    lines.push({
      key: "recoups_off_gross",
      label: `Less recoups off gross (${outsideRecoups.length})`,
      value: -outsideRecoupSum,
      sign: "subtract",
      ambiguous: true,
      note: outsideRecoups.map((r) => `${r.label}: ${formatUsd(r.amount)}`).join(" · "),
      provenance: outsideRecoups.map((r) => ({
        kind: "recoup_row" as const,
        row: { label: r.label, amount: r.amount, category: r.category, status: r.status },
        insideCap: false,
      })),
    });
  }

  lines.push({
    key: "expenses_capped",
    label:
      insideRecoupSum > 0
        ? `Less expenses + ${insideRecoups.length} inside-cap recoup${insideRecoups.length === 1 ? "" : "s"}${globalCap != null ? ` (capped to $${globalCap.toLocaleString()})` : ""}`
        : `Less expenses${globalCap != null ? ` (capped to $${globalCap.toLocaleString()})` : ""}`,
    value: -cappedExpenses,
    sign: "subtract",
    ambiguous: insideRecoupSum > 0,
    note: insideRecoupSum > 0
      ? `Recoups inside cap: ${insideRecoups.map((r) => r.label).join(", ")}`
      : undefined,
    provenance: [
      {
        kind: "expense_rows",
        rows: deductibleExpenses,
        capped:
          globalCap != null
            ? {
                cap: globalCap,
                raw: rawDeductible,
              }
            : undefined,
        perCategoryCaps: perCategory.map((p) => ({
          category: p.category,
          cap: p.cap,
          raw: p.raw,
        })),
      },
      ...insideRecoups.map(
        (r) =>
          ({
            kind: "recoup_row" as const,
            row: { label: r.label, amount: r.amount, category: r.category, status: r.status },
            insideCap: true,
          }) as const,
      ),
    ],
  });

  lines.push({
    key: "net_for_split",
    label: "Net for split",
    value: net,
    sign: "subtotal",
    provenance: [
      {
        kind: "computed",
        from:
          outsideRecoupSum > 0
            ? ["gross_box_office", "fees", "recoups_off_gross", "expenses_capped"]
            : ["gross_box_office", "fees", "expenses_capped"],
        formula: "gross − fees − (recoups off-gross, if any) − capped expenses",
      },
    ],
  });

  // ---- payout (deal-type specific) ----
  let payout = 0;
  let formula = "";
  if (cd.dealType === "flat") {
    payout = cd.guaranteeAmount ?? 0;
    formula = `flat guarantee = $${payout.toLocaleString()}`;
    lines.push({
      key: "guarantee_chosen",
      label: "Flat guarantee",
      value: payout,
      sign: "add",
      provenance: [
        {
          kind: "deal_clause",
          clause: `$${(cd.guaranteeAmount ?? 0).toLocaleString()} flat`,
          canonicalField: "guarantee_amount",
        },
      ],
    });
  } else if (cd.dealType === "percentage_of_gross") {
    payout = (cd.percentage ?? 0) * grossForPct;
    formula = `${((cd.percentage ?? 0) * 100).toFixed(0)}% × gross $${grossForPct.toLocaleString()} = $${payout.toFixed(0)}`;
    lines.push({
      key: "percentage_applied",
      label: `× ${((cd.percentage ?? 0) * 100).toFixed(0)}% of gross`,
      value: payout,
      sign: "multiplier",
      note: formula,
      provenance: [
        { kind: "deal_clause", clause: `${((cd.percentage ?? 0) * 100).toFixed(0)}% of gross`, canonicalField: "percentage" },
      ],
    });
  } else if (cd.dealType === "percentage_of_net") {
    payout = (cd.percentage ?? 0) * netForPct;
    formula = `${((cd.percentage ?? 0) * 100).toFixed(0)}% × net $${netForPct.toLocaleString()} = $${payout.toFixed(0)}`;
    lines.push({
      key: "percentage_applied",
      label: `× ${((cd.percentage ?? 0) * 100).toFixed(0)}% of net`,
      value: payout,
      sign: "multiplier",
      note: formula,
      provenance: [
        { kind: "deal_clause", clause: `${((cd.percentage ?? 0) * 100).toFixed(0)}% of net`, canonicalField: "percentage" },
      ],
    });
  } else if (cd.dealType === "vs") {
    const pct = ratchetPct ?? cd.percentage ?? 0;
    const basis = cd.percentageBasis === "net" ? netForPct : grossForPct;
    const pctSide = pct * basis;
    const guar = cd.guaranteeAmount ?? 0;
    payout = Math.max(guar, pctSide);
    const chose = payout === guar && guar >= pctSide ? "guarantee" : "percentage";
    formula = `max(guar $${guar.toLocaleString()}, ${(pct * 100).toFixed(0)}% × ${cd.percentageBasis} $${basis.toLocaleString()} = $${pctSide.toFixed(0)}) → ${chose}`;
    lines.push({
      key: chose === "guarantee" ? "guarantee_chosen" : "percentage_applied",
      label:
        chose === "guarantee"
          ? `Guarantee chosen ($${guar.toLocaleString()} > ${(pct * 100).toFixed(0)}% × ${cd.percentageBasis})`
          : `× ${(pct * 100).toFixed(0)}% of ${cd.percentageBasis} (beat guarantee $${guar.toLocaleString()})`,
      value: payout,
      sign: "multiplier",
      note: formula,
      provenance: [
        {
          kind: "deal_clause",
          clause: `$${guar.toLocaleString()} vs ${(pct * 100).toFixed(0)}% of ${cd.percentageBasis}`,
          canonicalField: "vs deal",
        },
        ...(ratchetPct != null
          ? [
              {
                kind: "bonus" as const,
                bonus: bonuses.find((b) => b.type === "tier_ratchet") as Bonus,
                triggered: true,
                reason: `tier ratchet applied (${(ratchetPct * 100).toFixed(0)}% replaces base)`,
              },
            ]
          : []),
      ],
    });
  } else if (cd.dealType === "door") {
    payout = net;
    formula = `door = net after expenses = $${net.toFixed(0)}`;
    lines.push({
      key: "percentage_applied",
      label: "Door deal: artist takes net after expenses",
      value: payout,
      sign: "multiplier",
      note: formula,
      provenance: [
        { kind: "deal_clause", clause: "door deal", canonicalField: "deal_type" },
      ],
    });
  }

  for (const b of bonusLines) lines.push(b.line);

  const totalToArtist = payout + bonusTotal;

  lines.push({
    key: "total_to_artist",
    label: "Total to artist",
    value: totalToArtist,
    sign: "final",
    provenance: [
      {
        kind: "computed",
        from: ["percentage_applied", "guarantee_chosen", "bonuses"],
        formula: `${formula}${bonusTotal > 0 ? ` + bonuses $${bonusTotal.toLocaleString()}` : ""}`,
      },
    ],
  });

  // Pick a representative recoup for the ambiguity banner (the first
  // non-zero one — marketing dominates empirically).
  const primaryRecoup =
    recoupsForCompute.find((r) => r.category === "marketing" && r.amount > 0) ??
    recoupsForCompute.find((r) => r.amount > 0);

  const recoupAmbiguity = primaryRecoup
    ? {
        label: primaryRecoup.label,
        amount: primaryRecoup.amount,
        appliedInsideCap: primaryRecoup.insideCap,
        insideCapTotal: insideTotal,
        outsideCapTotal: outsideTotal,
        gap: Math.abs(insideTotal - outsideTotal),
        source: cd.recoupDecisionSource,
      }
    : null;

  return {
    showId,
    canonicalDealPresent: true,
    dealType: cd.dealType,
    lines,
    totalToArtist,
    totalToArtistAlternate: cd.recoupInsideCap ? outsideTotal : insideTotal,
    recoupAmbiguity,
    comparisonRecorded: recordedTotalToArtist ?? null,
  };
}

function formatUsd(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
}
