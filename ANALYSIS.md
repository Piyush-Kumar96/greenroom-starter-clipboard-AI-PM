# ANALYSIS — Greenroom Settlement (the ultimate analysis doc)

> The one doc. Everything I dug out of `greenroom.db` + transcripts, organised
> as **problem → frequency → revenue impact → what it implies to build**.
> Conceptual primer lives in `BRAINSTORM.md` (preserved). Field meanings in
> `data_schema.md`. Reproducible: `python3 greenroom-starter/scripts/analysis.py`
> → also writes a `settlements_v2` table + `scripts/analysis_output.txt`.
>
> **Naming note:** you asked for `brainstorm.md`. A `BRAINSTORM.md` (your
> conceptual primer) already existed and macOS is case-insensitive, so writing
> `brainstorm.md` would have destroyed it. I kept it and put this analysis in
> `ANALYSIS.md`. Say the word if you want them merged.

---

## TL;DR — what the data actually says

1. **Revenue is NOT whale-shaped. It is deal-type-shaped and agency-shaped.**
   Top-10 shows = 6.2% of gross; top-10 artists = 33.7%. You cannot triage by
   "big shows." But **`vs` deals alone = 49.7% of all gross ($1.67M)**, and the
   in-app engine **cannot settle 62% of shows = 74.7% of gross ($2.51M).**
   That is the cut.
2. **The expense-approval question has no answer because the control doesn't
   exist.** `approved` is 100% true on all 2,943 rows. The real expense fight is
   **recoups** — $40.7K total, **$7.9K disputed (24 line items), marketing is
   the #1 disputed category ($5.7K / 11 lines).** "Instagram boost / Spotify ad /
   radio spot" *are* the problem line items — not via rejection, via clawback.
3. **A correct multi-deal-type engine is buildable today.** My V2 engine
   reproduces the recorded number within $1 on **72.4%** of shows and within $50
   on 73.9%; the residual variance is concentrated in `vs`/`door` and is itself
   a finding (it locates every show where the spreadsheet and the system
   disagree — total |variance| $96K).
4. **The root cause under every transcript is confirmed in the data:** the deal
   is a ghost (23 deals point to an email not in the system; 18 have bonus prose
   with empty `bonuses_json`), there is **no saved audit trail**
   (`calculation_json` 0/537), and **`status` lies in both directions**.

---

## INFO 1 — Where the money is (revenue concentration)

Canonical revenue = Σ `ticket_sales.gross` = **$3,367,146** over 537 shows
(24 months, one venue). Avg show $6,270.

### By agency ("highest-paying customers")
| # | Agency | Gross | % | Shows |
|---|---|--:|--:|--:|
| 1 | Wasserman | $988,671 | 29.4% | 102 |
| 2 | *Independent (no agency)* | $957,945 | 28.4% | 291 |
| 3 | WME | $606,251 | 18.0% | 41 |
| 4 | CAA | $516,062 | 15.3% | 48 |
| 5 | Paradigm | $298,217 | 8.9% | 55 |

Only 5 buckets, so no "top-10 vs tail." **Insight:** "Independent" is 291
unagented shows — the long tail of small bookings. The *agency* relationships
that route repeat tours are **Wasserman + WME + CAA = 62.7% of gross across just
191 shows.** WME ($606K, 41 shows) is simultaneously a top-3 revenue source
**and the named dispute hotspot** (Coastal Spell + "third marketing-recoup
dispute this year, all WME" + 5 settlements carry the seeded `hwang_pattern`
recoup). Concentration here is **relationship risk**, not billing risk.

### By show — flat, no whales
Top-10 shows = **$209K = 6.2%** of gross. Remaining 527 = 93.8%. Max single show
$22.3K. **Implication: every settlement matters; you cannot scope by show size.
Quality has to be uniform.**

### By deal type — *this is the cut*
| Deal type | Gross | % | Shows | Engine handles it? |
|---|--:|--:|--:|:--:|
| **vs** | **$1,673,072** | **49.7%** | 195 | ❌ |
| flat | $710,578 | 21.1% | 185 | ✅ |
| percentage_of_net | $710,141 | 21.1% | 109 | ❌ |
| percentage_of_gross | $142,248 | 4.2% | 18 | ✅ |
| door | $131,107 | 3.9% | 30 | ❌ |

**Supported (flat + %-gross) = 25.3% of gross / 38% of shows. Unsupported =
74.7% of gross / 62% of shows ($2,514,320 on 334 shows).** `vs` by itself is
half the company's money and the single most-disputed type (see Info 3). This
is the most defensible scoping number in the entire case.

### By artist & genre — moderately concentrated, not actionable
Top-10 artists = 33.7% (Pale Lake 4.8%, Nevada Sundown 4.0%…). Top-10 genres =
83.4% (indie rock 21%, indie pop 15%, americana 12%). Genre concentration is
real but it's a *booking* lever, not a *settlement* lever — note it, don't act
on it.

> **Info 1 verdict:** scope by **deal type** (vs deals) and protect by
> **agency relationship** (WME-class repeat routers). Ignore show-size and
> genre triage — the distribution forbids it.

---

## INFO 2 — Expenses: the approval question is the wrong question

**Finding: `approved` is `true` on 2,943/2,943 rows.** Every category, every
deal type, every description keyword → 100%. There is no approval workflow in
Greenroom. The user hypothesis ("if description = Instagram it doesn't get
approved") is *directionally right but mechanically wrong*: those line items
aren't rejected — they're **recouped**, and the recoup is what gets disputed.

### Where expense control actually happens
1. **Caps** (`expense_cap`, `hospitality_cap`) on the deal.
2. **Overage → absorbed by venue:** 68 rows, $5,894, **100% hospitality**
   (Mariana's "the whiskey ran over, I'm absorbing it"). Small, silent, venue
   eats it — but *unrecorded as a decision*.
3. **Overage / promo cost → recoup** (`recoups_json`): this is where the dollars
   and the disputes are.

### Recoups — the real Info 2 table
| Category | Agreed $ (n) | Disputed $ (n) | Dispute rate by $ |
|---|--:|--:|--:|
| **marketing** | $14,699 (46) | **$5,703 (11)** | **28%** |
| prior_advance | $12,818 (10) | – | 0% |
| production_overage | $4,091 (14) | $1,747 (8) | 30% |
| hospitality_overage | $1,138 (9) | $472 (5) | 29% |
| **Total** | **$32,746 (79)** | **$7,922 (24)** | **19%** |

- Marketing descriptions collapse to exactly three: **Instagram boost (126),
  Local radio spot (115), Spotify ad (113)**. These are pure promo spend the
  venue fronts and then claws back — and marketing is **the #1 disputed recoup
  category by both count and dollars.**
- The settlement note **"Marketing recoup pre-deducted from gross" recurs ~16×**
  (one of them `disputed`, `show_0159`) — i.e. the *exact* Coastal Spell
  ambiguity (recoup off gross vs inside the cap) is **institutionalised, not a
  one-off.** It's a templated habit nobody pinned down.

> **Info 2 verdict:** don't build expense approval — it's a phantom. The real
> problem is **recoup treatment is ambiguous and undocumented**: inside-cap vs
> off-gross is decided per-settlement, verbally, and ~1 recoup dollar in 5 is
> contested. Frequency: 84 settlements / 103 lines. Revenue impact: ~$40.7K
> moved by recoups, ~$7.9K actively contested, plus the unquantifiable agency
> goodwill (WME pattern).

---

## INFO 3 — Settlement V2 engine (all deal types) + variance

Built `lib/dealMath.ts`-equivalent logic for **all five** deal types and ran it
over all 537 shows → table **`settlements_v2`** (in `greenroom.db`).

### Formulas implemented (gaps filled from product context)
| Type | Formula used | Source |
|---|---|---|
| flat | `guarantee + bonuses` | dealMath.ts |
| percentage_of_gross | `pct × gross_for_pct + bonuses` | dealMath.ts |
| percentage_of_net | `pct × (gross − fees − capped_expenses) + bonuses` | inferred |
| **vs** | `max(guarantee, pct × basis) + bonuses` (basis = net or gross per `percentage_basis`) | dispute-thread.md (Coastal Spell math) |
| door | `net box office − capped_expenses` (artist takes door, venue keeps bar; no guarantee/% in data) | inferred + flagged assumption |

Shared rules: `net = gross − fees − expenses`; deductible expenses = `approved &&
!absorbed_by_venue`; **hospitality capped to `hospitality_cap`** then **total
capped to `expense_cap`** (overage → venue absorbs); comps with
`counts_toward_gross` added to the % basis; **bonuses** (gross_threshold /
sellout≥95% / attendance / tier_ratchet) applied; **agreed recoups deducted off
the top**, disputed recoups tracked separately.

### Validation against the recorded number
| Metric | Result |
|---|--:|
| V2 == recorded within **$1** | **389 / 537 (72.4%)** |
| within $50 | 397 (73.9%) |
| Total \|variance\| | **$96,012** |
| Mean \|variance\| / show | $179 |

| Deal type | n | mean \|var\| | total \|var\| |
|---|--:|--:|--:|
| door | 30 | $470 | $14,114 |
| **vs** | 195 | $299 | **$58,284** |
| percentage_of_gross | 18 | $148 | $2,665 |
| percentage_of_net | 109 | $81 | $8,791 |
| flat | 185 | $66 | $12,159 |

**Reading the variance (this is the valuable part, not the 72%):**
- Flat is ~exact (residual = unmodelled prose bonuses → confirms "ghost bonus").
- `vs` carries **$58K of the $96K** divergence — the type the engine never
  handled is exactly where the system number and the spreadsheet number disagree
  most. Every large-variance row (`show_0221` $3,676, `show_0016` −$3,221,
  `show_0152` −$2,756 …) is a `vs` or `door` deal: **these are the shows where
  Mariana's Google Sheet and Greenroom would have told different stories — and
  no one would have known, because `calculation_json` is empty.**
- Coastal Spell sanity check: V2 = **$13,005** via
  `max($5,000, 80% × net $16,256)`; recorded = $12,285 (the conceded WME read).
  The $720 gap *is* the dispute — V2 surfaces it instead of burying it.

> **Info 3 verdict:** the calculator is the *cheap* part — a correct multi-type
> engine is demonstrably buildable now. Its real value is **diff-as-trust**:
> recompute, show the work, and flag the lines where the answer is sensitive
> (recoup placement, comp-toward-gross, ghost bonus). The engine is the
> vehicle; provenance is the product.

---

## INFO 4 — Free text → v1 requirements (first principles)

Mined `deal_notes_freetext` (537), `settlements.notes` (46, all signal),
`signoff_text` (521), `expenses.description` (648).

### What the deal notes reveal
- Avg 72 chars, a terse restatement of the deal — and it **is** the authoritative
  version (matches the brief). Structured fields are a lossy projection of it.
- **23 (4.3%) point to an external doc** — *"Performance bonuses per the deal
  memo (see email thread)."* The binding terms are in an inbox. **136 (25.3%)**
  reference a bonus/escalator in prose; **18** have bonus prose with **empty
  `bonuses_json`** → quantified "ghost bonus."
- Renegotiation history lives only here: *"Renegotiated up from %-only deal
  three weeks before show — agent insisted on a floor."* Nowhere structured.

### What the 46 settlement notes reveal (canned phrases = systemic patterns)
| Recurring note | ~freq | What it means |
|---|--:|---|
| "Marketing recoup pre-deducted from gross" | ~16 | The Coastal Spell ambiguity, **templated** (1 disputed) |
| "Backline charge waived" | ~9 | Venue concession, decided ad hoc, unpriced |
| "Hospitality $87 absorbed — over rider" | ~8 | Silent venue absorption, matches `absorbed_by_venue` |
| "Comp tickets: 12. Revenue impact accepted." | ~8 | Comp-toward-gross decided verbally, barely logged |
| `show_0001`: "TM flagged IG boost recoup… never resolved… carrying as outstanding" | 1 | A **"paid" settlement with unresolved money** |
| `show_0007`: "TM signed off… assistant emailed Monday questioning production-overage" | 1 | Status=`disputed` ≠ what happened |

### v1 requirements (first principles — what the text *demands* exist)
1. **A canonical deal object** both sides see, that captures what today only
   lives in prose/email: guarantee, %, basis, **every cap with its
   inside/outside-recoup flag explicit**, bonuses, comp-toward-gross rule,
   renegotiation history. Ingest the agent's deal email → structured terms →
   **ambiguity flagged, not silently resolved.**
2. **A settlement that shows its work.** Every line traceable to a source
   (ticket sales, receipt, cap, recoup). Persist it (`calculation_json` is the
   empty column that proves this is missing).
3. **An immutable record of the 2am conversation** — what the TM actually
   assented to, line by line, timestamped. Replaces "trust + short-term memory."
4. **Pre-show risk flagging** — surface on Wednesday the deals whose terms are
   ambiguous or whose hospitality will blow the cap (Marcus/Mariana/Diego all
   independently asked for this).
5. **One status that cannot lie** — derived from the artifacts, not a free
   field a human forgets to update.

---

## Synthesis — frequency × revenue impact (what to actually weigh)

| Problem | Frequency | $ / trust impact | Build leverage |
|---|---|---|---|
| Engine can't do vs/%-net/door | **62% of shows, 74.7% of gross** | $2.51M flows around the product; 82% on spreadsheets | **Highest** — the scoping number |
| Deal is a ghost (prose/email, no canon) | 100% (prose authoritative); 23 point to email; 18 ghost bonuses | Root cause of nearly every dispute incl. Coastal Spell ($720 + WME goodwill) | **Highest** — fixes the *cause* |
| Recoup treatment ambiguous/undocumented | 84 settlements, 103 lines, ~16 "pre-deducted" notes | $40.7K moved, $7.9K disputed, marketing #1 | High — narrow, quantified |
| No saved audit trail / can't show work | 100% (`calculation_json` 0/537) | Every disputed/next-day pushback; ~40% of settlements get pushback | High — trust is the real product |
| Status lies (both directions) | ≥6 confirmed (4 seeded + show_0001 + coastal) | Money carried as "paid" while unresolved | Medium — symptom of #2/#4 |
| Comp-toward-gross decided verbally | ~8 notes + 1,935 comp rows | Quiet, recurring, small-$ | Low-Med — fold into deal object |
| Expense *approval* | 0 (field dead) | $0 | **Do not build** |

**The two threads that dominate on both axes:** (a) **deal-type coverage —
`vs` deals**, and (b) **a canonical, provenanced deal+settlement record**. They
are the same bet from two ends: a correct `vs` engine nobody can see the math of
buys no trust; a provenance layer with no `vs` engine still sends Mariana to the
spreadsheet. Ship them together, scoped to `vs`.

→ Decisions and the build/don't-build proposal: **`STRATEGY.md`.**
