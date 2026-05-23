"use client";

/**
 * ExpenseRowEditor — one row inside the "Less expenses" provenance block.
 *
 * POS-pulled value is shown read-only by default. Pencil opens an inline
 * edit; on save the row stores `override_amount` + `override_note`. The
 * settlement engine then reads the override; the original amount stays on
 * the row for the audit trail.
 */

import { useState, useTransition } from "react";
import { Check, Loader2, Pencil, RotateCcw, X } from "lucide-react";
import { overrideExpense } from "@/lib/v2Actions";
import { formatMoney } from "@/lib/format";

type Row = {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  overrideAmount: number | null;
  overrideNote: string | null;
  overrideAt: Date | null;
};

export function ExpenseRowEditor({ showId, row }: { showId: string; row: Row }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [amountStr, setAmountStr] = useState(
    (row.overrideAmount ?? row.amount).toString(),
  );
  const [note, setNote] = useState(row.overrideNote ?? "");

  const hasOverride = row.overrideAmount != null;
  const effective = row.overrideAmount ?? row.amount;

  function save() {
    const n = parseFloat(amountStr);
    if (!Number.isFinite(n)) return;
    start(async () => {
      await overrideExpense({
        showId,
        expenseId: row.id,
        amount: n,
        note: note || undefined,
      });
      setEditing(false);
    });
  }

  function clearOverride() {
    start(async () => {
      await overrideExpense({ showId, expenseId: row.id, amount: null });
      setEditing(false);
      setAmountStr(row.amount.toString());
      setNote("");
    });
  }

  if (editing) {
    return (
      <div className="grid grid-cols-[80px_1fr_auto_auto] gap-2 items-center text-[11.5px] font-mono tabular text-ink-700 py-1">
        <span className="text-ink-500">{row.category}</span>
        <span className="text-ink-700 truncate">{row.description || "—"}</span>
        <div className="flex items-center gap-1">
          <span className="text-ink-400 text-[10px]">POS</span>
          <span className="text-ink-400 line-through">
            {formatMoney(row.amount)}
          </span>
          <span className="text-ink-300">→</span>
          <span className="text-ink-500">$</span>
          <input
            type="number"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            className="w-20 rounded ring-1 ring-ink-200/80 px-1.5 py-0.5 text-right font-mono tabular bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            autoFocus
          />
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] font-medium bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-50"
            title="Save override"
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
            onClick={() => setEditing(false)}
            disabled={pending}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] font-medium ring-1 ring-inset ring-ink-200/80 text-ink-700 hover:bg-ink-50"
            title="Cancel"
          >
            <X className="h-3 w-3" />
          </button>
          {hasOverride && (
            <button
              type="button"
              onClick={clearOverride}
              disabled={pending}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] font-medium text-rose-700 hover:bg-rose-50"
              title="Revert to POS value"
            >
              <RotateCcw className="h-3 w-3" /> Revert
            </button>
          )}
        </div>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why the override? (e.g. receipt was $432, not $300)"
          className="col-span-4 bg-canvas-soft/40 rounded px-2 py-1 text-[11px] text-ink-700 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[80px_1fr_auto_auto] gap-2 items-center text-[11.5px] font-mono tabular text-ink-700 py-0.5 group">
      <span className="text-ink-500">{row.category}</span>
      <span className="text-ink-700 truncate">{row.description || "—"}</span>
      <span className="flex items-center gap-1 whitespace-nowrap">
        {hasOverride ? (
          <>
            <span className="text-ink-400 line-through text-[10.5px]">
              {formatMoney(row.amount)}
            </span>
            <span className="text-brand-800 font-semibold">
              {formatMoney(effective)}
            </span>
          </>
        ) : (
          <span>{formatMoney(effective)}</span>
        )}
      </span>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] text-ink-400 hover:text-brand-800 hover:bg-brand-50 opacity-0 group-hover:opacity-100 transition-opacity"
        title="Edit from receipt"
      >
        <Pencil className="h-3 w-3" />
        {hasOverride ? "edit" : "edit"}
      </button>
      {hasOverride && row.overrideNote && (
        <div className="col-span-4 -mt-0.5 pl-[88px] text-[10.5px] text-ink-500 italic">
          → {row.overrideNote}
        </div>
      )}
    </div>
  );
}
