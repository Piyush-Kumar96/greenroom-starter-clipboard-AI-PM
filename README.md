# Greenroom — Applied AI PM Case Study

Two Next.js apps living side-by-side. They are the **before** and **after** of
a venue-settlement workflow rebuild:

| App | Port | Database | What it is |
|---|---|---|---|
| `greenroom-starter/` | **3000** | `greenroom-starter/data/greenroom.db` | The original product — preserved untouched so the seams (prose-only deals, single-party sign-off, ambiguous recoups) are inspectable. |
| `greenroom-v2/` | **3005** | `greenroom-v2/data/greenroom-v2.db` | The rebuilt slice — structured deal annex, 3-party sign-off, per-recoup inside/outside-cap decisions, editable expenses on show day, settlement engine. |

Both states are preserved on disk and in git. Running them in parallel is the
intended setup — open `localhost:3000` and `localhost:3005` in two tabs and
diff the experiences.

For the business reasoning behind what changed and why, see
[`ANALYSIS.md`](./ANALYSIS.md).

---

## Prerequisites

- Node.js **20+** (anything that runs Next 16)
- npm (bundled with Node)
- macOS / Linux / WSL — the dev scripts assume a POSIX shell for `rm -f` in
  `db:reset`. On Windows, use WSL or swap that to `del` manually.

---

## First-time setup

Clone, then install + seed each app once.

```bash
git clone https://github.com/Piyush-Kumar96/greenroom-starter-clipboard-AI-PM.git
cd greenroom-starter-clipboard-AI-PM

# --- starter (port 3000) ---
cd greenroom-starter
npm install
npm run db:reset        # creates SQLite DB at data/greenroom.db and seeds it

# --- v2 (port 3005) ---
cd ../greenroom-v2
npm install
npm run db:reset        # creates SQLite DB at data/greenroom-v2.db, seeds, then runs v2 migration
```

`db:reset` is idempotent — re-run anytime to wipe the local DB back to the
seeded demo state.

---

## Run both apps

In two terminals:

```bash
# terminal 1 — starter
cd greenroom-starter && npm run dev      # → http://localhost:3000

# terminal 2 — v2
cd greenroom-v2 && npm run dev           # → http://localhost:3005
```

The starter uses Next's default port 3000; v2 is pinned to 3005 in its
`package.json` (`next dev -p 3005`) so they coexist.

---

## Where to look first

Once both are running, the most informative comparison paths:

| What | Starter (`:3000`) | v2 (`:3005`) |
|---|---|---|
| Shows list | `/shows` | `/shows` |
| One show — deal + box office + expenses | `/shows/[id]` | `/shows/[id]` |
| Settlement | `/shows/[id]/settle` | `/shows/[id]/settle` |
| Deal annex (structured) | — | `/shows/[id]/deal-annex` |
| External sign-off live link | — | `/sign/[token]` |

The Coastal Spell show in the seed is the canonical dispute scenario — open
it in both apps and the structural differences become obvious.

---

## Repo layout

```
.
├── ANALYSIS.md            ← business reasoning behind the rebuild
├── greenroom-starter/     ← original app (port 3000)
└── greenroom-v2/          ← rebuilt slice (port 3005)
    ├── V2_README.md       ← deeper dive on what v2 changed
    └── SESSION_TRANSCRIPT.md
```

Both apps share the same stack: **Next.js 16 (App Router) · React 19 ·
TypeScript · Tailwind v4 · Drizzle ORM · libSQL (local SQLite file)**. No
external services, no API keys, no `.env` required for local dev.

---

## Useful scripts (per app)

```bash
npm run dev          # dev server
npm run build        # production build
npm run start        # serve the production build
npm run lint         # eslint
npm run db:push      # drizzle push schema → SQLite
npm run db:seed      # seed data
npm run db:reset     # wipe + push + seed (the one-shot reset)
npm run db:studio    # drizzle studio (browse the DB visually)
```

`greenroom-v2` also has `npm run db:migrate-v2` for the v2-only tables
(`canonical_deals`, `settlement_signoffs`, `settlement_line_agreements`,
`signoff_sends`, `recoup_decisions`). `db:reset` already chains it.

---

## Troubleshooting

- **Port already in use** — kill the other Next process or override:
  `next dev -p 3010`.
- **`Error: no such table`** — you skipped seeding. Run `npm run db:reset`
  in that app's directory.
- **Stale lockfile after pull** — `rm -rf node_modules .next && npm install`.

---

## Provenance

`greenroom-starter/` is forked from the case-study starter at
[`samay-cbh/greenroom-starter`](https://github.com/samay-cbh/greenroom-starter)
and is preserved here unmodified (no upstream changes). `greenroom-v2/` is
the new work built on top.

## License

Provided as-is for review of the Applied AI PM case study. Do whatever you
want with it.
