/**
 * v2 migration — adds the new tables the rebuilt settlement flow needs.
 * Idempotent: CREATE TABLE IF NOT EXISTS.
 *
 * All new tables are venue-scoped (venue_id column) so the data model is
 * multi-tenant even though the seeded data is one venue (The Crescent).
 *
 *   canonical_deals               structured "annex" deal Mariana enters
 *   settlement_line_agreements    immutable per-line agree/dispute events
 *   signoff_sends                 every email/live-link send + ack record
 *   recoup_decisions              explicit inside-vs-outside-cap log
 *
 * Run:  npm run db:migrate-v2
 */

import { client } from "./index";

async function exec(sql: string) {
  await client.execute(sql);
}

/** ALTER TABLE ADD COLUMN that swallows "duplicate column" errors so the
 *  migration stays idempotent. SQLite has no ADD COLUMN IF NOT EXISTS. */
async function addColumn(table: string, columnDecl: string) {
  try {
    await client.execute(`ALTER TABLE ${table} ADD COLUMN ${columnDecl}`);
  } catch (e: unknown) {
    const msg = (e as { message?: string })?.message ?? String(e);
    if (!/duplicate column name/i.test(msg)) throw e;
  }
}

async function main() {
  console.log("→ migrating v2 schema");

  await exec(`
    CREATE TABLE IF NOT EXISTS canonical_deals (
      id TEXT PRIMARY KEY,
      show_id TEXT NOT NULL UNIQUE,
      venue_id TEXT NOT NULL,
      deal_type TEXT NOT NULL,
      guarantee_amount REAL,
      percentage REAL,
      percentage_basis TEXT,
      expense_cap REAL,
      hospitality_cap REAL,
      recoup_inside_cap INTEGER NOT NULL DEFAULT 1,
      recoup_decision_source TEXT NOT NULL DEFAULT 'default',
      comps_toward_gross_policy TEXT NOT NULL DEFAULT 'none',
      bonuses_json TEXT,
      deal_text TEXT,
      entered_by_user_id TEXT,
      entered_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      FOREIGN KEY (show_id) REFERENCES shows(id),
      FOREIGN KEY (venue_id) REFERENCES venues(id),
      FOREIGN KEY (entered_by_user_id) REFERENCES users(id)
    )
  `);

  await exec(`
    CREATE TABLE IF NOT EXISTS settlement_line_agreements (
      id TEXT PRIMARY KEY,
      show_id TEXT NOT NULL,
      venue_id TEXT NOT NULL,
      line_key TEXT NOT NULL,
      party TEXT NOT NULL,
      action TEXT NOT NULL,
      amount REAL,
      note TEXT,
      at INTEGER NOT NULL,
      FOREIGN KEY (show_id) REFERENCES shows(id),
      FOREIGN KEY (venue_id) REFERENCES venues(id)
    )
  `);
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_sla_show ON settlement_line_agreements(show_id)`,
  );

  await exec(`
    CREATE TABLE IF NOT EXISTS signoff_sends (
      id TEXT PRIMARY KEY,
      show_id TEXT NOT NULL,
      venue_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      recipients TEXT NOT NULL,
      subject TEXT,
      body TEXT,
      live_link_token TEXT,
      sent_at INTEGER NOT NULL,
      sent_by_user_id TEXT,
      opened_at INTEGER,
      acknowledged_at INTEGER,
      acknowledged_by_email TEXT,
      FOREIGN KEY (show_id) REFERENCES shows(id),
      FOREIGN KEY (venue_id) REFERENCES venues(id),
      FOREIGN KEY (sent_by_user_id) REFERENCES users(id)
    )
  `);
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_signoff_show ON signoff_sends(show_id)`,
  );
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_signoff_token ON signoff_sends(live_link_token)`,
  );

  await exec(`
    CREATE TABLE IF NOT EXISTS recoup_decisions (
      id TEXT PRIMARY KEY,
      show_id TEXT NOT NULL,
      venue_id TEXT NOT NULL,
      recoup_label TEXT NOT NULL,
      recoup_amount REAL,
      applied_inside_cap INTEGER NOT NULL,
      source TEXT NOT NULL,
      decided_by_user_id TEXT,
      decided_at INTEGER NOT NULL,
      note TEXT,
      FOREIGN KEY (show_id) REFERENCES shows(id),
      FOREIGN KEY (venue_id) REFERENCES venues(id),
      FOREIGN KEY (decided_by_user_id) REFERENCES users(id)
    )
  `);
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_recoup_show ON recoup_decisions(show_id)`,
  );

  // v2.1 — additive columns on canonical_deals + new settlement_signoffs table
  await addColumn("canonical_deals", "caps_json TEXT");
  await addColumn("canonical_deals", "recoups_planned_json TEXT");
  await addColumn("canonical_deals", "agency_spoc_name TEXT");
  await addColumn("canonical_deals", "agency_spoc_email TEXT");

  // v2.2 — receipt-based expense overrides
  await addColumn("expenses", "override_amount REAL");
  await addColumn("expenses", "override_note TEXT");
  await addColumn("expenses", "override_by_user_id TEXT");
  await addColumn("expenses", "override_at INTEGER");

  await exec(`
    CREATE TABLE IF NOT EXISTS settlement_signoffs (
      id TEXT PRIMARY KEY,
      show_id TEXT NOT NULL,
      venue_id TEXT NOT NULL,
      party TEXT NOT NULL,
      party_name TEXT,
      party_email TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      sent_at INTEGER,
      signed_at INTEGER,
      signed_by_token TEXT,
      dispute_note TEXT,
      live_link_token TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (show_id) REFERENCES shows(id),
      FOREIGN KEY (venue_id) REFERENCES venues(id)
    )
  `);
  await exec(
    `CREATE INDEX IF NOT EXISTS idx_signoff_settle_show ON settlement_signoffs(show_id)`,
  );

  console.log("✓ v2 tables ensured");

  // Seed one canonical deal for Coastal Spell so the new screens have data
  const venueId = (
    await client.execute({ sql: "SELECT id FROM venues LIMIT 1" })
  ).rows[0]?.id as string | undefined;
  const userId = (
    await client.execute({
      sql: "SELECT id FROM users WHERE role='booker' LIMIT 1",
    })
  ).rows[0]?.id as string | undefined;

  if (venueId) {
    const showId = "show_coastal_spell_dispute";
    const existing = await client.execute({
      sql: "SELECT id FROM canonical_deals WHERE show_id = ?",
      args: [showId],
    });
    if (existing.rows.length === 0) {
      const now = Date.now();
      await client.execute({
        sql: `INSERT INTO canonical_deals
          (id, show_id, venue_id, deal_type, guarantee_amount, percentage,
           percentage_basis, expense_cap, hospitality_cap, caps_json,
           recoups_planned_json, recoup_inside_cap,
           recoup_decision_source, comps_toward_gross_policy, bonuses_json,
           deal_text, agency_spoc_name, agency_spoc_email,
           entered_by_user_id, entered_at, status)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        args: [
          `cdeal_${showId}`,
          showId,
          venueId,
          "vs",
          5000,
          0.8,
          "net",
          2500,
          500,
          JSON.stringify([
            { category: "all", amount: 2500, note: "Global expense cap" },
            { category: "hospitality", amount: 500 },
          ]),
          JSON.stringify([
            {
              id: "recoup_marketing_default",
              category: "marketing",
              label: "Marketing recoup (Spotify pre-show ad spend)",
              amount: 900,
              insideCap: true, // Coastal-Spell-prevention setting
            },
          ]),
          1, // inside cap = default — the Coastal-Spell-prevention setting
          "default",
          "none",
          JSON.stringify([
            {
              type: "gross_threshold",
              label: "+$1,000 if gross > $25,000",
              threshold: 25000,
              amount: 1000,
              stacks: true,
            },
          ]),
          "Hey Mariana — Coastal Spell at the Crescent 3/14. $5,000 vs 80% of net after expenses, expenses capped at $2,500, marketing recoup of $900 against gross. Hospitality cap $500. +$1,000 bonus over $25k gross. Andrea",
          "Andrea Vance",
          "andrea.vance@wme.com",
          userId ?? null,
          now,
          "draft",
        ],
      });
      console.log("✓ seeded canonical_deals for Coastal Spell");
    }
  }

  console.log("done.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
