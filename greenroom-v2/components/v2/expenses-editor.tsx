"use client";

/**
 * ExpensesEditor — the expenses panel on the show detail page.
 *
 * Two classes of rows:
 *   - `ticketing` — POS-fed, machine pulled, immutable. Shown with a "POS"
 *     pill; no edit / delete affordances surface.
 *   - everything else — user-managed. Inline edit (amount + description +
 *     absorbed flag) and delete are available. New rows are added via the
 *     "Add expense" affordance, which uses the distinct expense-category
 *     dropdown sourced from `EXPENSE_CATEGORIES`.
 *
 * Lives on the show detail page so Mariana can finalize the books on the
 * final day, once all receipts are in.
 */

import { useState, useTransition } from "react";
import { Check, Loader2, Pencil, Plus, Trash2, X, Lock } from "lucide-react";
import { PlainBadge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/format";
import { EXPENSE_CATEGORIES } from "@/lib/v2Constants";
import { addExpense, updateExpense, deleteExpense } from "@/lib/v2Actions";

type ExpenseRow = {
  id: string;
  category: string;
  amount: number;
  description: string | null;
  absorbedByVenue: boolean;
};

type EditableCategory = (typeof EXPENSE_CATEGORIES)[number]["value"];

const CATEGORY_LABEL: Record<string, string> = {
  ticketing: "Ticketing",
  ...Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.value, c.label])),
};

export function ExpensesEditor({
  showId,
  expenses,
}: {
  showId: string;
  expenses: ExpenseRow[];
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const totalPassedThrough = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((s, e) => s + e.amount, 0);

  return (
    <div className="space-y-4">
      {expenses.length === 0 && !adding ? (
        <div className="text-[13px] text-ink-400">No expenses entered yet.</div>
      ) : (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left border-b border-ink-100/80">
              <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold">Category</th>
              <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold">Description</th>
              <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold text-right">Amount</th>
              <th className="py-2 eyebrow text-[10px] text-ink-400 font-semibold w-[120px] text-right">
                {/* actions column */}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100/60">
            {expenses.map((e) =>
              editingId === e.id ? (
                <EditRow
                  key={e.id}
                  showId={showId}
                  row={e}
                  onDone={() => setEditingId(null)}
                />
              ) : (
                <DisplayRow
                  key={e.id}
                  showId={showId}
                  row={e}
                  onEdit={() => setEditingId(e.id)}
                />
              ),
            )}
            {adding && (
              <AddRow showId={showId} onDone={() => setAdding(false)} />
            )}
            <tr className="font-medium">
              <td className="py-3" colSpan={2}>
                Total (passed through)
              </td>
              <td className="py-3 text-right font-mono tabular">
                {formatMoney(totalPassedThrough)}
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      )}

      {!adding && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium ring-1 ring-inset ring-ink-200 text-ink-700 hover:bg-canvas-soft/60 hover:ring-ink-300 transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Add expense
        </button>
      )}
    </div>
  );
}

function DisplayRow({
  showId,
  row,
  onEdit,
}: {
  showId: string;
  row: ExpenseRow;
  onEdit: () => void;
}) {
  const [pending, start] = useTransition();
  const isTicketing = row.category === "ticketing";

  function onDelete() {
    if (isTicketing) return;
    if (!confirm("Delete this expense? This cannot be undone.")) return;
    start(async () => {
      await deleteExpense({ showId, expenseId: row.id });
    });
  }

  return (
    <tr className="group">
      <td className="py-2.5">
        <span className="capitalize">
          {CATEGORY_LABEL[row.category] ?? row.category}
        </span>
        {isTicketing && (
          <PlainBadge variant="default" className="ml-2">
            <Lock className="h-2.5 w-2.5 mr-0.5" />
            POS · machine fed
          </PlainBadge>
        )}
        {row.absorbedByVenue && (
          <PlainBadge variant="amber" className="ml-2">
            absorbed
          </PlainBadge>
        )}
      </td>
      <td className="py-2.5 text-ink-500">{row.description ?? "—"}</td>
      <td className="py-2.5 text-right font-mono tabular">
        {formatMoney(row.amount)}
      </td>
      <td className="py-2.5 text-right">
        {isTicketing ? (
          <span className="text-[10.5px] text-ink-300 italic">immutable</span>
        ) : (
          <div className="inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] text-ink-500 hover:text-brand-800 hover:bg-brand-50"
              title="Edit expense"
            >
              <Pencil className="h-3 w-3" /> Edit
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={pending}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] text-rose-600 hover:bg-rose-50 disabled:opacity-50"
              title="Delete expense"
            >
              {pending ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Trash2 className="h-3 w-3" />
              )}
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

function EditRow({
  showId,
  row,
  onDone,
}: {
  showId: string;
  row: ExpenseRow;
  onDone: () => void;
}) {
  const [amountStr, setAmountStr] = useState(row.amount.toString());
  const [description, setDescription] = useState(row.description ?? "");
  const [absorbed, setAbsorbed] = useState(row.absorbedByVenue);
  const [pending, start] = useTransition();

  function save() {
    const n = parseFloat(amountStr);
    if (!Number.isFinite(n) || n < 0) return;
    start(async () => {
      await updateExpense({
        showId,
        expenseId: row.id,
        amount: n,
        description: description || null,
        absorbedByVenue: absorbed,
      });
      onDone();
    });
  }

  return (
    <tr className="bg-canvas-soft/40">
      <td className="py-2.5 align-top capitalize">
        {CATEGORY_LABEL[row.category] ?? row.category}
        <div className="mt-1.5 text-[10.5px] text-ink-400">
          Category is fixed — delete &amp; re-add to change.
        </div>
      </td>
      <td className="py-2 align-top">
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Stagehand call · 4 hrs"
          className="w-full rounded ring-1 ring-ink-200/80 px-2 py-1 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
        />
        <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-ink-500">
          <input
            type="checkbox"
            checked={absorbed}
            onChange={(e) => setAbsorbed(e.target.checked)}
            className="h-3 w-3"
          />
          Absorbed by venue (don&apos;t pass through to artist)
        </label>
      </td>
      <td className="py-2 align-top text-right">
        <div className="inline-flex items-center gap-1">
          <span className="text-ink-500">$</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            className="w-24 rounded ring-1 ring-ink-200/80 px-2 py-1 text-right text-[12.5px] font-mono tabular focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
            autoFocus
          />
        </div>
      </td>
      <td className="py-2 align-top text-right">
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Check className="h-3 w-3" />
            )}
            Save
          </button>
          <button
            type="button"
            onClick={onDone}
            disabled={pending}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium ring-1 ring-inset ring-ink-200/80 text-ink-700 hover:bg-ink-50"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </td>
    </tr>
  );
}

function AddRow({ showId, onDone }: { showId: string; onDone: () => void }) {
  const [category, setCategory] = useState<EditableCategory>(
    EXPENSE_CATEGORIES[0].value,
  );
  const [amountStr, setAmountStr] = useState("");
  const [description, setDescription] = useState("");
  const [absorbed, setAbsorbed] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save() {
    const n = parseFloat(amountStr);
    if (!Number.isFinite(n) || n < 0) {
      setError("Enter a non-negative amount.");
      return;
    }
    setError(null);
    start(async () => {
      try {
        await addExpense({
          showId,
          category,
          amount: n,
          description: description || null,
          absorbedByVenue: absorbed,
        });
        onDone();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }

  return (
    <tr className="bg-brand-50/30">
      <td className="py-2.5 align-top">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as EditableCategory)}
          className="rounded ring-1 ring-ink-200/80 px-2 py-1 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
        >
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </td>
      <td className="py-2 align-top">
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Optional description (receipt #, vendor, etc.)"
          className="w-full rounded ring-1 ring-ink-200/80 px-2 py-1 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
        />
        <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-ink-500">
          <input
            type="checkbox"
            checked={absorbed}
            onChange={(e) => setAbsorbed(e.target.checked)}
            className="h-3 w-3"
          />
          Absorbed by venue
        </label>
        {error && (
          <div className="mt-1 text-[11px] text-rose-700">{error}</div>
        )}
      </td>
      <td className="py-2 align-top text-right">
        <div className="inline-flex items-center gap-1">
          <span className="text-ink-500">$</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            placeholder="0.00"
            className="w-24 rounded ring-1 ring-ink-200/80 px-2 py-1 text-right text-[12.5px] font-mono tabular focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
            autoFocus
          />
        </div>
      </td>
      <td className="py-2 align-top text-right">
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Check className="h-3 w-3" />
            )}
            Add
          </button>
          <button
            type="button"
            onClick={onDone}
            disabled={pending}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium ring-1 ring-inset ring-ink-200/80 text-ink-700 hover:bg-ink-50"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </td>
    </tr>
  );
}
