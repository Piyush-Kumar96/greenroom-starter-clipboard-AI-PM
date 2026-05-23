# greenroom-v2 — the rebuilt settlement slice

Sibling of `greenroom-starter`. Runs on **port 3005** with its own database
at `data/greenroom-v2.db`. The original product is preserved untouched at
`localhost:3000`.

## What's new (vs greenroom-starter)

| Surface | Route | What it is |
|---|---|---|
| **Deal annex (manual input)** | `/shows/[id]/deal-annex` | The venue manager enters the structured deal. No AI in v1. Recoup placement (inside vs outside cap) is an explicit, required field — the one that prevents the Coastal Spell class of dispute. |
| **Provenanced settlement** | `/shows/[id]/settle` | Single scrolling statement. Each line expands inline to its source (ticket-sale rows, expense receipts, deal clause, comps, bonus, recoup row). Per-line TM/agent agree-or-dispute chips. Status is **derived** from the chips — no one types "disputed". |
| **Recoup ambiguity banner** | inline on `/settle` | Shows the applied placement, the gap to the alternate read, and one-click override or "confirm with agent." Every choice is logged in `recoup_decisions`. |
| **Send for sign-off** | inline on both screens | Live link to the same artifact, sent to `agents.email` + `artists.manager_email`. No PDF. Reused at deal-annex time (Wed prevention) and post-settlement (next-morning). |
| **Public live-link view** | `/sign/[token]` | What the agent / artist manager opens. Same statement, per-line chips for them. |

## New tables (all venue-scoped — multi-tenant by data model)

```
canonical_deals               structured "annex" deal (one per show)
settlement_line_agreements    immutable per-line agree/dispute events
signoff_sends                 every email/live-link send + ack record
recoup_decisions              explicit inside-vs-outside-cap log
```

Existing tables are unchanged. `settlements_v2` (analysis-only) still exists.

## Run both side-by-side

```bash
# port 3000 — original product
cd greenroom-starter && npm run dev

# port 3005 — rebuilt slice
cd greenroom-v2 && npm run dev
```

## Try the demo

1. `http://localhost:3005/shows/show_coastal_spell_dispute/settle`
   - Statement renders. Total to artist: **$12,284.80** (= the WME read, the
     final agreed Coastal Spell number — the dispute that never happens).
   - Recoup ambiguity banner shows the gap to the outside-cap read ($720).
   - Each line expands to provenance. Tap "TM sign" / "Agent sign" chips.
   - "Send for sign-off" → live link to `/sign/[token]`.
2. `http://localhost:3005/shows/show_0001/deal-annex`
   - A show without a canonical deal — enter terms, save, redirected to settle.

## Why no AI in v1

Per direction: AI is a time-saver, not the foundation. Manual structured input
lands the same artifact (canonical deal → provenanced settlement → both-sides
live link). AI extraction of the deal email is a v2 add-on that plugs into the
same `canonical_deals` table.

## Multi-tenancy

The current product has one tenant of data (The Crescent). The new tables all
carry `venue_id`. The only seam where venue is resolved is
`lib/v2Queries.ts::getCurrentVenueId()` — that's the single spot real auth
would slot in.

## Backend port

Next.js is full-stack today; there is no separate API server. If/when one is
broken out, suggested ports: **`4005`** (API), **`5005`** (workers).
