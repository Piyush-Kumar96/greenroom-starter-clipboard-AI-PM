/**
 * Single source of truth for the dropdown options the deal-annex form
 * exposes. Sourced from the actual data:
 *   - expense categories: from expenses.category enum (and confirmed against
 *     the live row distribution — hospitality, sound, production, lights,
 *     marketing, backline, security, other)
 *   - recoup categories: from settlements.recoupsJson distinct values
 *     (marketing, hospitality_overage, production_overage, prior_advance,
 *     damages, other)
 */

export const EXPENSE_CATEGORIES = [
  { value: "hospitality", label: "Hospitality" },
  { value: "sound", label: "Sound" },
  { value: "production", label: "Production" },
  { value: "lights", label: "Lights" },
  { value: "marketing", label: "Marketing" },
  { value: "backline", label: "Backline" },
  { value: "security", label: "Security" },
  { value: "other", label: "Other" },
] as const;

/**
 * "all" is the global cap on total deductible expenses. The remaining values
 * are per-category caps (the typical case is hospitality, sometimes marketing).
 */
export const CAP_CATEGORIES = [
  { value: "all", label: "All expenses (global cap)" },
  ...EXPENSE_CATEGORIES,
] as const;

export const RECOUP_CATEGORIES = [
  { value: "marketing", label: "Marketing recoup" },
  { value: "hospitality_overage", label: "Hospitality overage" },
  { value: "production_overage", label: "Production overage" },
  { value: "prior_advance", label: "Prior advance" },
  { value: "damages", label: "Damages" },
  { value: "other", label: "Other" },
] as const;

export const DEAL_TYPES = [
  { value: "flat", label: "Flat guarantee" },
  { value: "vs", label: "Guarantee vs %" },
  { value: "percentage_of_gross", label: "% of gross" },
  { value: "percentage_of_net", label: "% of net" },
  { value: "door", label: "Door deal" },
] as const;

export const BONUS_RULE_TYPES = [
  { value: "gross_threshold", label: "Gross threshold" },
  { value: "sellout", label: "Sellout (≥95% capacity)" },
  { value: "attendance_threshold", label: "Attendance threshold" },
  { value: "tier_ratchet", label: "Tier ratchet" },
] as const;

export const SIGNOFF_PARTIES = [
  {
    value: "agency",
    label: "Agency",
    description: "Agent SPOC — confirms agency-side terms and split",
  },
  {
    value: "venue_gm",
    label: "Venue GM",
    description: "Mariana's manager — confirms venue-side numbers",
  },
  {
    value: "band",
    label: "Band",
    description: "Electronic signature, in person or via email",
  },
] as const;
