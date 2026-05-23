"use client";

/**
 * DealAnnexForm — the structured deal-annex Mariana fills in. Lives inline
 * on the show details page, in place of the legacy "Deal terms" card.
 *
 * Layout (matches the spec):
 *   1. Deal type (dropdown)
 *   2. Terms — conditional on deal type (flat → amount only, % → just %, vs → both)
 *   3. Money terms
 *      3a. Caps          [category dropdown + amount, + to add row]
 *      3b. Recoups       [category dropdown + label + amount + inside/outside cap]
 *   4. Bonus rules — rule engine (type dropdown + parameters per type)
 *   5. Ticket sales + expenses (READ-ONLY — POS pull, immutable; empty + locked
 *      for pre-show)
 *   6. Agency SPOC (name + email — drives the agency sign-off)
 *   Save → "Generate settlement" routes to /settle (v1-style lifecycle with
 *   3-party sign-off).
 */

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ChevronDown,
  Loader2,
  Lock,
  Plus,
  Save,
  Trash2,
  Wand2,
} from "lucide-react";
import { generateSettlement, upsertCanonicalDeal } from "@/lib/v2Actions";
import type {
  Bonus,
  CanonicalDeal,
  CapRow,
  Comp,
  Expense,
  PlannedRecoup,
  TicketSale,
} from "@/db/schema";
import {
  BONUS_RULE_TYPES,
  CAP_CATEGORIES,
  DEAL_TYPES,
  RECOUP_CATEGORIES,
} from "@/lib/v2Constants";
import { formatMoney } from "@/lib/format";

type DealType = "flat" | "percentage_of_gross" | "percentage_of_net" | "vs" | "door";

export function DealAnnexForm({
  showId,
  initial,
  prosePrefill,
  ticketSales,
  expenses,
  comps: _comps,
  showInFuture,
  agentDefaults,
}: {
  showId: string;
  initial: CanonicalDeal | null;
  prosePrefill?: string;
  ticketSales: TicketSale[];
  expenses: Expense[];
  comps: Comp[];
  /** True if the show date is in the future — POS data is locked and empty. */
  showInFuture: boolean;
  agentDefaults?: { name?: string | null; email?: string | null };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [generating, startGenerate] = useTransition();

  // --- deal type + terms ---
  const [dealType, setDealType] = useState<DealType>(
    (initial?.dealType as DealType) ?? "vs",
  );
  const [guarantee, setGuarantee] = useState(
    initial?.guaranteeAmount?.toString() ?? "",
  );
  const [pctStr, setPctStr] = useState(
    initial?.percentage != null ? (initial.percentage * 100).toString() : "",
  );
  const [basis, setBasis] = useState<"gross" | "net">(
    (initial?.percentageBasis as "gross" | "net") ?? "net",
  );

  // --- caps ---
  const [caps, setCaps] = useState<CapRow[]>(() => {
    if (initial?.capsJson) {
      try {
        const v = JSON.parse(initial.capsJson);
        if (Array.isArray(v) && v.length > 0) return v;
      } catch {}
    }
    // Fall back to legacy fields if structured caps not yet set
    const fallback: CapRow[] = [];
    if (initial?.expenseCap != null)
      fallback.push({ category: "all", amount: initial.expenseCap });
    if (initial?.hospitalityCap != null)
      fallback.push({ category: "hospitality", amount: initial.hospitalityCap });
    return fallback;
  });

  // --- recoups ---
  const [recoups, setRecoups] = useState<PlannedRecoup[]>(() => {
    if (initial?.recoupsPlannedJson) {
      try {
        const v = JSON.parse(initial.recoupsPlannedJson);
        if (Array.isArray(v)) return v;
      } catch {}
    }
    return [];
  });

  // --- bonus rules ---
  const [bonuses, setBonuses] = useState<Bonus[]>(() => {
    if (initial?.bonusesJson) {
      try {
        const v = JSON.parse(initial.bonusesJson);
        if (Array.isArray(v)) return v;
      } catch {}
    }
    return [];
  });

  // --- agency SPOC ---
  const [agencyName, setAgencyName] = useState(
    initial?.agencySpocName ?? agentDefaults?.name ?? "",
  );
  const [agencyEmail, setAgencyEmail] = useState(
    initial?.agencySpocEmail ?? agentDefaults?.email ?? "",
  );

  // --- supporting fields (less primary but kept) ---
  const [compsPolicy, setCompsPolicy] = useState<
    "none" | "sponsor_promo" | "all_non_artist_gl"
  >((initial?.compsTowardGrossPolicy as never) ?? "none");
  const [dealText, setDealText] = useState(initial?.dealText ?? prosePrefill ?? "");

  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const needsGuarantee = dealType === "flat" || dealType === "vs";
  const needsPercentage =
    dealType === "percentage_of_gross" ||
    dealType === "percentage_of_net" ||
    dealType === "vs";
  const needsBasis = dealType === "vs";

  function num(v: string): number | null {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  }

  // Project the structured caps into the legacy single-cap fields so the
  // settlement engine (still reading expenseCap/hospitalityCap on the deal
  // for now) keeps working on day one.
  const legacyExpenseCap = useMemo(
    () => caps.find((c) => c.category === "all")?.amount ?? null,
    [caps],
  );
  const legacyHospCap = useMemo(
    () => caps.find((c) => c.category === "hospitality")?.amount ?? null,
    [caps],
  );

  // Derive a single recoupInsideCap flag from the planned recoups (or default
  // true). The settle screen's per-recoup placement still lives on the
  // recoups themselves; this flag is kept for back-compat.
  const recoupInsideAggregate = useMemo(() => {
    const flagged = recoups.filter((r) => r.amount > 0);
    if (flagged.length === 0) return initial?.recoupInsideCap ?? true;
    return flagged.every((r) => r.insideCap);
  }, [recoups, initial?.recoupInsideCap]);

  function buildPayload() {
    return {
      showId,
      dealType,
      guaranteeAmount: needsGuarantee ? num(guarantee) : null,
      percentage: needsPercentage ? (num(pctStr) ?? 0) / 100 : null,
      percentageBasis: needsBasis
        ? basis
        : dealType === "percentage_of_gross"
          ? ("gross" as const)
          : dealType === "percentage_of_net"
            ? ("net" as const)
            : null,
      expenseCap: legacyExpenseCap,
      hospitalityCap: legacyHospCap,
      capsJson: caps.length > 0 ? JSON.stringify(caps) : null,
      recoupsPlannedJson: recoups.length > 0 ? JSON.stringify(recoups) : null,
      recoupInsideCap: recoupInsideAggregate,
      compsTowardGrossPolicy: compsPolicy,
      bonusesJson: bonuses.length > 0 ? JSON.stringify(bonuses) : null,
      dealText: dealText || null,
      agencySpocName: agencyName || null,
      agencySpocEmail: agencyEmail || null,
    };
  }

  function onSave(after?: "stay" | "generate") {
    setError(null);
    if (needsGuarantee && !num(guarantee)) {
      setError("Guarantee is required for this deal type.");
      return;
    }
    startTransition(async () => {
      try {
        await upsertCanonicalDeal({ ...buildPayload(), status: "draft" });
        setSavedAt(new Date());
        if (after === "generate") {
          startGenerate(async () => {
            await generateSettlement({ showId });
            router.push(`/shows/${showId}/settle`);
          });
        } else {
          router.refresh();
        }
      } catch (e: unknown) {
        setError((e as Error)?.message ?? "Save failed");
      }
    });
  }

  return (
    <div className="space-y-5">
      {/* ROW A — deal type + terms + agency SPOC side-by-side on wide screens */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Section title="1 · Deal type" hint="Picks which fields are required below.">
          <Dropdown
            value={dealType}
            options={DEAL_TYPES.map((d) => ({ value: d.value, label: d.label }))}
            onChange={(v) => setDealType(v as DealType)}
          />
        </Section>

        <Section
          title="2 · Terms"
          hint={
            dealType === "flat"
              ? "Single guaranteed amount."
              : dealType === "vs"
                ? "Greater of guarantee or % of (gross/net)."
                : dealType === "door"
                  ? "Artist takes the door (no fixed terms)."
                  : "Percentage of (gross/net) only."
          }
        >
          <div className="grid grid-cols-2 gap-3">
            {needsGuarantee && (
              <FieldNum
                label="Guarantee ($)"
                value={guarantee}
                onChange={setGuarantee}
                placeholder="5000"
              />
            )}
            {needsPercentage && (
              <FieldNum
                label="Percentage (%)"
                value={pctStr}
                onChange={setPctStr}
                placeholder="80"
                max={100}
              />
            )}
            {needsBasis && (
              <div className="col-span-2">
                <FieldChoice
                  label="Percentage applied to"
                  value={basis}
                  onChange={(v) => setBasis(v as "gross" | "net")}
                  options={[
                    { value: "net", label: "Net (after expenses)" },
                    { value: "gross", label: "Gross (before expenses)" },
                  ]}
                />
              </div>
            )}
            {dealType === "door" && (
              <div className="col-span-2 text-[12px] text-ink-500 italic">
                Door deal: artist takes net after expenses. No fixed terms.
              </div>
            )}
          </div>
        </Section>

        <Section
          title="6 · Agency SPOC"
          hint="Pre-filled from the artist's agent — drives the agency sign-off."
        >
          <div className="space-y-3">
            <FieldText
              label="SPOC name"
              value={agencyName}
              onChange={setAgencyName}
              placeholder="Andrea Vance"
            />
            <FieldText
              label="SPOC email"
              value={agencyEmail}
              onChange={setAgencyEmail}
              placeholder="andrea.vance@wme.com"
              type="email"
            />
          </div>
        </Section>
      </div>

      {/* ROW B — Money terms (caps + recoups side-by-side on wide screens) */}
      <Section
        title="3 · Money terms"
        hint="Caps are ceilings on deductible expenses. Recoups are venue costs deducted off the top — each one explicit on inside vs outside the cap."
      >
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Subsection
            title="3a · Caps"
            hint="Use 'All expenses' for the global cap. Add per-category caps with +."
          >
            <CapRowsEditor caps={caps} onChange={setCaps} />
          </Subsection>
          <Subsection
            title="3b · Recoups"
            hint="Each recoup carries its own inside/outside-cap flag — the Coastal-Spell-prevention field."
            accent="amber"
          >
            <RecoupRowsEditor recoups={recoups} onChange={setRecoups} />
          </Subsection>
        </div>
      </Section>

      {/* ROW C — Bonus rules (full width) */}
      <Section
        title="4 · Bonus rules"
        hint="Each rule is read by the settlement calculator at show-night. Identifiers below tell the engine which check to run."
      >
        <BonusRulesEditor bonuses={bonuses} onChange={setBonuses} />
      </Section>

      {/* ROW D — Ticket sales + expenses (READ-ONLY) */}
      <Section
        title="5 · Ticket sales & day-of expenses"
        hint="Pulled from the POS and expense system. Immutable here — they update as the show progresses."
      >
        <PosReadOnlyBlock
          ticketSales={ticketSales}
          expenses={expenses}
          showInFuture={showInFuture}
        />
      </Section>

      {/* ROW E — raw deal text (full width, compact) */}
      <Section
        title="Original deal text"
        hint="Paste the email body or note. Stored as-is for provenance."
      >
        <textarea
          value={dealText}
          onChange={(e) => setDealText(e.target.value)}
          rows={3}
          placeholder="Hey Mariana — $5,000 vs 80% of net after expenses..."
          className="w-full rounded-md border border-ink-200/80 bg-white px-3 py-2 text-[12.5px] font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </Section>

      {/* ---------- validation + actions ---------- */}
      {error && (
        <div className="flex items-start gap-2 text-[12px] text-rose-700">
          <AlertTriangle className="h-3.5 w-3.5 mt-0.5" /> {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-4 border-t border-ink-100/80">
        <div className="text-[11.5px] text-ink-400">
          {savedAt
            ? `Saved ${savedAt.toLocaleTimeString()}`
            : "Edits autosave when you generate the settlement."}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSave("stay")}
            disabled={pending || generating}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-[12.5px] font-medium ring-1 ring-inset bg-white text-ink-700 ring-ink-200/80 hover:bg-ink-50 disabled:opacity-50 transition-colors"
          >
            {pending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save draft
          </button>
          <button
            type="button"
            onClick={() => onSave("generate")}
            disabled={pending || generating}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-[13px] font-medium bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-50 transition-colors"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            Generate settlement
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Sub-editors ---------------- */

function CapRowsEditor({
  caps,
  onChange,
}: {
  caps: CapRow[];
  onChange: (next: CapRow[]) => void;
}) {
  const used = new Set(caps.map((c) => c.category));
  return (
    <div className="space-y-2">
      {caps.length === 0 && (
        <div className="text-[12px] text-ink-400 italic">
          No caps set. Click + to add a global or per-category cap.
        </div>
      )}
      {caps.map((row, i) => (
        <div
          key={i}
          className="flex items-center gap-2 bg-white rounded-md ring-1 ring-ink-200/80 px-2 py-1.5"
        >
          <select
            value={row.category}
            onChange={(e) => {
              const next = [...caps];
              next[i] = { ...row, category: e.target.value as CapRow["category"] };
              onChange(next);
            }}
            className="bg-transparent text-[12.5px] font-medium text-ink-800 focus:outline-none focus:ring-2 focus:ring-brand-500 rounded px-1 py-0.5"
          >
            {CAP_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value} disabled={c.value !== row.category && used.has(c.value)}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="text-[11px] text-ink-400">cap at</span>
          <span className="text-ink-500">$</span>
          <input
            type="number"
            value={row.amount}
            onChange={(e) => {
              const next = [...caps];
              next[i] = { ...row, amount: parseFloat(e.target.value) || 0 };
              onChange(next);
            }}
            className="w-24 bg-transparent text-[12.5px] font-mono tabular focus:outline-none focus:ring-2 focus:ring-brand-500 rounded px-1 py-0.5"
            placeholder="2500"
          />
          <input
            type="text"
            value={row.note ?? ""}
            onChange={(e) => {
              const next = [...caps];
              next[i] = { ...row, note: e.target.value || undefined };
              onChange(next);
            }}
            placeholder="note (optional)"
            className="flex-1 bg-transparent text-[11.5px] text-ink-600 focus:outline-none focus:ring-2 focus:ring-brand-500 rounded px-1 py-0.5"
          />
          <button
            type="button"
            onClick={() => onChange(caps.filter((_, j) => j !== i))}
            className="text-ink-400 hover:text-rose-700 p-1 rounded transition-colors"
            title="Remove cap"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          // Default to the first unused category
          const next = CAP_CATEGORIES.find((c) => !used.has(c.value)) ?? CAP_CATEGORIES[0];
          onChange([...caps, { category: next.value, amount: 0 }]);
        }}
        className="inline-flex items-center gap-1 text-[12px] text-brand-700 hover:text-brand-900 font-medium px-2 py-1 rounded-md ring-1 ring-inset ring-brand-200/60 hover:bg-brand-50"
      >
        <Plus className="h-3 w-3" /> Add cap
      </button>
    </div>
  );
}

function RecoupRowsEditor({
  recoups,
  onChange,
}: {
  recoups: PlannedRecoup[];
  onChange: (next: PlannedRecoup[]) => void;
}) {
  return (
    <div className="space-y-2">
      {recoups.length === 0 && (
        <div className="text-[12px] text-ink-500 italic">
          No recoups planned. Click + to add a marketing / advance / overage line.
        </div>
      )}
      {recoups.map((row, i) => (
        <div
          key={row.id}
          className="bg-white rounded-md ring-1 ring-amber-200/60 px-3 py-2 space-y-1.5"
        >
          <div className="flex items-center gap-2">
            <select
              value={row.category}
              onChange={(e) => {
                const next = [...recoups];
                next[i] = {
                  ...row,
                  category: e.target.value as PlannedRecoup["category"],
                };
                onChange(next);
              }}
              className="bg-transparent text-[12.5px] font-medium text-ink-800 focus:outline-none focus:ring-2 focus:ring-brand-500 rounded px-1 py-0.5"
            >
              {RECOUP_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <span className="text-ink-500">$</span>
            <input
              type="number"
              value={row.amount}
              onChange={(e) => {
                const next = [...recoups];
                next[i] = { ...row, amount: parseFloat(e.target.value) || 0 };
                onChange(next);
              }}
              className="w-24 bg-transparent text-[12.5px] font-mono tabular focus:outline-none focus:ring-2 focus:ring-brand-500 rounded px-1 py-0.5"
              placeholder="900"
            />
            <button
              type="button"
              onClick={() => onChange(recoups.filter((_, j) => j !== i))}
              className="text-ink-400 hover:text-rose-700 p-1 ml-auto rounded transition-colors"
              title="Remove recoup"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={row.label}
            onChange={(e) => {
              const next = [...recoups];
              next[i] = { ...row, label: e.target.value };
              onChange(next);
            }}
            placeholder="Label (e.g. Spotify pre-show ad spend)"
            className="w-full bg-canvas-soft/40 rounded px-2 py-1 text-[12px] focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
          <div className="flex items-center gap-3 text-[11.5px]">
            <span className="text-ink-500">Placement:</span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                checked={row.insideCap}
                onChange={() => {
                  const next = [...recoups];
                  next[i] = { ...row, insideCap: true };
                  onChange(next);
                }}
                className="h-3 w-3 text-brand-700"
              />
              <span className="text-ink-700">Inside cap (artist-favourable)</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                checked={!row.insideCap}
                onChange={() => {
                  const next = [...recoups];
                  next[i] = { ...row, insideCap: false };
                  onChange(next);
                }}
                className="h-3 w-3 text-brand-700"
              />
              <span className="text-ink-700">Outside cap (off gross)</span>
            </label>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...recoups,
            {
              id: `recoup_${Math.random().toString(36).slice(2, 8)}`,
              category: "marketing",
              label: "",
              amount: 0,
              insideCap: true,
            },
          ])
        }
        className="inline-flex items-center gap-1 text-[12px] text-amber-800 hover:text-amber-900 font-medium px-2 py-1 rounded-md ring-1 ring-inset ring-amber-200/60 hover:bg-amber-50"
      >
        <Plus className="h-3 w-3" /> Add recoup
      </button>
    </div>
  );
}

function BonusRulesEditor({
  bonuses,
  onChange,
}: {
  bonuses: Bonus[];
  onChange: (next: Bonus[]) => void;
}) {
  return (
    <div className="space-y-2">
      {bonuses.length === 0 && (
        <div className="text-[12px] text-ink-400 italic">
          No bonus rules. Click + to add a gross threshold, sellout, attendance, or
          tier-ratchet rule.
        </div>
      )}
      {/* Two-column grid on wide screens so rules don't sit in a narrow column */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
        {bonuses.map((b, i) => (
          <BonusRow
            key={i}
            bonus={b}
            onChange={(next) => {
              const arr = [...bonuses];
              arr[i] = next;
              onChange(arr);
            }}
            onRemove={() => onChange(bonuses.filter((_, j) => j !== i))}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {BONUS_RULE_TYPES.map((rt) => (
          <button
            key={rt.value}
            type="button"
            onClick={() => onChange([...bonuses, defaultBonusFor(rt.value as Bonus["type"])])}
            className="inline-flex items-center gap-1 text-[11.5px] text-brand-700 hover:text-brand-900 font-medium px-2 py-1 rounded-md ring-1 ring-inset ring-brand-200/60 hover:bg-brand-50"
          >
            <Plus className="h-3 w-3" /> {rt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function BonusRow({
  bonus,
  onChange,
  onRemove,
}: {
  bonus: Bonus;
  onChange: (b: Bonus) => void;
  onRemove: () => void;
}) {
  const idTag = BONUS_RULE_TYPES.find((b2) => b2.value === bonus.type)?.label ?? bonus.type;

  return (
    <div className="bg-white rounded-md ring-1 ring-ink-200/80 px-3 py-2.5 space-y-2">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center px-1.5 py-px rounded text-[10px] font-mono uppercase tracking-wider bg-brand-50 ring-1 ring-brand-200/50 text-brand-800">
          {idTag} · id: {bonus.type}
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="text-ink-400 hover:text-rose-700 p-1 rounded transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <input
        type="text"
        value={bonus.label}
        onChange={(e) => onChange({ ...bonus, label: e.target.value })}
        placeholder="Bonus label (shown on settlement line)"
        className="w-full bg-canvas-soft/40 rounded px-2 py-1 text-[12px] focus:outline-none focus:ring-2 focus:ring-brand-500"
      />

      {bonus.type === "gross_threshold" && (
        <div className="grid grid-cols-3 gap-2 text-[11.5px]">
          <FieldNum
            label="Gross threshold ($)"
            value={bonus.threshold.toString()}
            onChange={(v) => onChange({ ...bonus, threshold: parseFloat(v) || 0 })}
            placeholder="25000"
          />
          <FieldNum
            label="Bonus amount ($)"
            value={bonus.amount.toString()}
            onChange={(v) => onChange({ ...bonus, amount: parseFloat(v) || 0 })}
            placeholder="1000"
          />
          <FieldChoice
            label="Stacks?"
            value={bonus.stacks ? "yes" : "no"}
            onChange={(v) => onChange({ ...bonus, stacks: v === "yes" })}
            options={[
              { value: "no", label: "No" },
              { value: "yes", label: "Yes — stacks with other tiers" },
            ]}
          />
          <RuleHint>
            if gross ≥ {formatNum(bonus.threshold)} then add ${formatNum(bonus.amount)}
          </RuleHint>
        </div>
      )}

      {bonus.type === "sellout" && (
        <div className="grid grid-cols-2 gap-2">
          <FieldNum
            label="Bonus amount ($)"
            value={bonus.amount.toString()}
            onChange={(v) => onChange({ ...bonus, amount: parseFloat(v) || 0 })}
            placeholder="500"
          />
          <RuleHint>
            if tickets sold ≥ 95% of capacity then add ${formatNum(bonus.amount)}
          </RuleHint>
        </div>
      )}

      {bonus.type === "attendance_threshold" && (
        <div className="grid grid-cols-3 gap-2">
          <FieldNum
            label="Attendance threshold"
            value={bonus.threshold.toString()}
            onChange={(v) => onChange({ ...bonus, threshold: parseFloat(v) || 0 })}
            placeholder="500"
          />
          <FieldNum
            label="Bonus amount ($)"
            value={bonus.amount.toString()}
            onChange={(v) => onChange({ ...bonus, amount: parseFloat(v) || 0 })}
            placeholder="500"
          />
          <RuleHint>
            if tickets sold ≥ {formatNum(bonus.threshold)} then add ${formatNum(bonus.amount)}
          </RuleHint>
        </div>
      )}

      {bonus.type === "tier_ratchet" && (
        <TierRatchetEditor
          bonus={bonus}
          onChange={(b) => onChange(b)}
        />
      )}
    </div>
  );
}

function TierRatchetEditor({
  bonus,
  onChange,
}: {
  bonus: Extract<Bonus, { type: "tier_ratchet" }>;
  onChange: (b: Bonus) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[10.5px] text-ink-500 uppercase tracking-wider">Tiers (by % sold of capacity)</div>
      {bonus.tiers.map((t, i) => (
        <div key={i} className="flex items-center gap-2 text-[12px]">
          <span className="text-ink-500">from</span>
          <input
            type="number"
            value={(t.from * 100).toFixed(0)}
            onChange={(e) => {
              const next = [...bonus.tiers];
              next[i] = { ...t, from: (parseFloat(e.target.value) || 0) / 100 };
              onChange({ ...bonus, tiers: next });
            }}
            className="w-14 rounded ring-1 ring-ink-200/80 px-2 py-1 font-mono tabular text-right"
          />
          <span className="text-ink-500">% to</span>
          <input
            type="number"
            value={t.to == null ? "" : (t.to * 100).toFixed(0)}
            onChange={(e) => {
              const next = [...bonus.tiers];
              const raw = e.target.value;
              next[i] = { ...t, to: raw === "" ? null : (parseFloat(raw) || 0) / 100 };
              onChange({ ...bonus, tiers: next });
            }}
            placeholder="∞"
            className="w-14 rounded ring-1 ring-ink-200/80 px-2 py-1 font-mono tabular text-right"
          />
          <span className="text-ink-500">% → pay</span>
          <input
            type="number"
            value={(t.percentage * 100).toFixed(0)}
            onChange={(e) => {
              const next = [...bonus.tiers];
              next[i] = { ...t, percentage: (parseFloat(e.target.value) || 0) / 100 };
              onChange({ ...bonus, tiers: next });
            }}
            className="w-14 rounded ring-1 ring-ink-200/80 px-2 py-1 font-mono tabular text-right"
          />
          <span className="text-ink-500">%</span>
          <button
            type="button"
            onClick={() =>
              onChange({
                ...bonus,
                tiers: bonus.tiers.filter((_, j) => j !== i),
              })
            }
            className="text-ink-400 hover:text-rose-700 p-1 rounded transition-colors"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange({
            ...bonus,
            tiers: [
              ...bonus.tiers,
              { from: bonus.tiers.at(-1)?.to ?? 0.5, to: null, percentage: 0.85 },
            ],
          })
        }
        className="inline-flex items-center gap-1 text-[11.5px] text-brand-700 font-medium px-2 py-1 rounded-md ring-1 ring-inset ring-brand-200/60 hover:bg-brand-50"
      >
        <Plus className="h-3 w-3" /> Add tier
      </button>
      <RuleHint>
        replace the base % with the tier % whose [from%, to%) contains tickets-sold ÷ capacity
      </RuleHint>
    </div>
  );
}

function defaultBonusFor(t: Bonus["type"]): Bonus {
  if (t === "gross_threshold")
    return {
      type: "gross_threshold",
      label: "Gross threshold bonus",
      threshold: 25000,
      amount: 1000,
      stacks: true,
    };
  if (t === "sellout")
    return { type: "sellout", label: "Sellout bonus", amount: 500 };
  if (t === "attendance_threshold")
    return {
      type: "attendance_threshold",
      label: "Attendance threshold bonus",
      threshold: 500,
      amount: 500,
    };
  return {
    type: "tier_ratchet",
    label: "Tier ratchet",
    tiers: [
      { from: 0, to: 0.8, percentage: 0.7 },
      { from: 0.8, to: null, percentage: 0.85 },
    ],
  };
}

/* ---------------- POS read-only ---------------- */

function PosReadOnlyBlock({
  ticketSales,
  expenses,
  showInFuture,
}: {
  ticketSales: TicketSale[];
  expenses: Expense[];
  showInFuture: boolean;
}) {
  const grossSoFar = ticketSales.reduce((s, t) => s + t.gross, 0);
  const totalFees = ticketSales.reduce((s, t) => s + t.fees, 0);
  const totalQty = ticketSales.reduce((s, t) => s + (t.qty ?? 0), 0);
  const expByCat = expenses.reduce<Record<string, number>>((acc, e) => {
    if (!e.absorbedByVenue) acc[e.category] = (acc[e.category] ?? 0) + e.amount;
    return acc;
  }, {});
  const totalExpenses = Object.values(expByCat).reduce((s, v) => s + v, 0);

  return (
    <div className="space-y-3">
      {showInFuture && (
        <div className="flex items-start gap-2 text-[12px] text-ink-500 bg-canvas-soft rounded-md p-3 ring-1 ring-ink-200/50">
          <Lock className="h-3.5 w-3.5 mt-0.5 text-ink-400" />
          <div>
            Show is in the future — no POS data yet. These figures auto-populate
            as tickets sell and expenses get logged. They&apos;re always
            read-only here.
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/50 p-3">
          <div className="flex items-center justify-between mb-2">
            <div className="eyebrow text-[10px] text-ink-500">Ticket sales (POS)</div>
            <Lock className="h-3 w-3 text-ink-300" />
          </div>
          {ticketSales.length === 0 ? (
            <div className="text-[12px] text-ink-400 italic">No sales captured yet.</div>
          ) : (
            <div className="space-y-1">
              <div className="text-[18px] font-mono tabular font-semibold text-ink-900">
                {formatMoney(grossSoFar)}
              </div>
              <div className="text-[11.5px] text-ink-500 font-mono">
                {totalQty} tix · {formatMoney(totalFees)} in fees · {ticketSales.length}{" "}
                captures
              </div>
            </div>
          )}
        </div>
        <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/50 p-3">
          <div className="flex items-center justify-between mb-2">
            <div className="eyebrow text-[10px] text-ink-500">Expenses (logged)</div>
            <Lock className="h-3 w-3 text-ink-300" />
          </div>
          {expenses.length === 0 ? (
            <div className="text-[12px] text-ink-400 italic">None logged yet.</div>
          ) : (
            <div className="space-y-1">
              <div className="text-[18px] font-mono tabular font-semibold text-ink-900">
                {formatMoney(totalExpenses)}
              </div>
              <div className="text-[11.5px] text-ink-500">
                {Object.entries(expByCat)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 4)
                  .map(([cat, v]) => (
                    <span key={cat} className="mr-2 font-mono">
                      {cat}: {formatMoney(v)}
                    </span>
                  ))}
                {Object.keys(expByCat).length > 4 && (
                  <span className="text-ink-400">…</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- primitives ---------------- */

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  accent?: "amber";
}) {
  return (
    <div className="rounded-lg border bg-white p-5 border-ink-200/80">
      <div className="text-[13px] font-semibold text-ink-900">{title}</div>
      {hint && (
        <div className="text-[11.5px] text-ink-500 mt-0.5 mb-3 leading-relaxed">
          {hint}
        </div>
      )}
      {!hint && <div className="mb-3" />}
      {children}
    </div>
  );
}

function Subsection({
  title,
  hint,
  accent,
  children,
}: {
  title: string;
  hint?: string;
  accent?: "amber";
  children: React.ReactNode;
}) {
  return (
    <div
      className={[
        "rounded-md ring-1 p-3",
        accent === "amber"
          ? "bg-amber-50/30 ring-amber-200/60"
          : "bg-canvas-soft/40 ring-ink-200/60",
      ].join(" ")}
    >
      <div className="text-[12px] font-semibold text-ink-800">{title}</div>
      {hint && (
        <div className="text-[11px] text-ink-500 mt-0.5 mb-2.5 leading-relaxed">
          {hint}
        </div>
      )}
      {!hint && <div className="mb-2" />}
      {children}
    </div>
  );
}

function Dropdown({
  value,
  options,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative inline-block">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none w-full rounded-md border border-ink-200/80 bg-white pl-3 pr-8 py-2 text-[13px] font-medium focus:outline-none focus:ring-2 focus:ring-brand-500"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-400 pointer-events-none" />
    </div>
  );
}

function FieldText({
  label,
  value,
  onChange,
  placeholder,
  type,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div>
      <div className="eyebrow text-[10px] text-ink-500 mb-1">{label}</div>
      <input
        type={type ?? "text"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-ink-200/80 bg-white px-3 py-1.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-brand-500"
      />
    </div>
  );
}

function FieldNum({
  label,
  value,
  onChange,
  placeholder,
  hint,
  max,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  max?: number;
}) {
  return (
    <div>
      <div className="eyebrow text-[10px] text-ink-500 mb-1">{label}</div>
      <input
        type="number"
        value={value}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-ink-200/80 bg-white px-3 py-1.5 text-[13px] font-mono tabular focus:outline-none focus:ring-2 focus:ring-brand-500"
      />
      {hint && (
        <div className="text-[10.5px] text-ink-400 mt-1 leading-snug">{hint}</div>
      )}
    </div>
  );
}

function FieldChoice({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div>
      <div className="eyebrow text-[10px] text-ink-500 mb-1">{label}</div>
      <div className="space-y-1.5">
        {options.map((o) => (
          <label
            key={o.value}
            className={[
              "flex items-center gap-2 px-3 py-1.5 rounded-md text-[12.5px] ring-1 ring-inset cursor-pointer transition-colors",
              value === o.value
                ? "bg-brand-50 text-brand-900 ring-brand-200/80"
                : "bg-white text-ink-700 ring-ink-200/80 hover:bg-ink-50",
            ].join(" ")}
          >
            <input
              type="radio"
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="h-3.5 w-3.5 text-brand-700 focus:ring-brand-500"
            />
            {o.label}
          </label>
        ))}
      </div>
    </div>
  );
}

function RuleHint({ children }: { children: React.ReactNode }) {
  return (
    <div className="col-span-full text-[11px] text-ink-500 italic">
      Rule → <span className="font-mono not-italic text-ink-700">{children}</span>
    </div>
  );
}

function formatNum(n: number) {
  return n.toLocaleString();
}
