/**
 * Quick test: sign each party on Coastal Spell, verify line agreements get
 * stamped on the mapped line-chip parties.
 *
 * Run: npx tsx scripts/test-signoff-sync.ts
 */

// Stub out next/cache.revalidatePath so we can call server actions from a script.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require("module");
const _resolve = Module._resolveFilename;
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request === "next/cache") {
    return require.resolve("./stub-next-cache.js");
  }
  return _resolve.call(this, request, ...rest);
};

import { db } from "../db";
import { settlementSignoffs, settlementLineAgreements } from "../db/schema";
import { eq, and } from "drizzle-orm";

async function countLineAgreements(party: "agent" | "mariana" | "tm") {
  const rows = await db
    .select()
    .from(settlementLineAgreements)
    .where(
      and(
        eq(settlementLineAgreements.showId, "show_coastal_spell_dispute"),
        eq(settlementLineAgreements.party, party),
      ),
    );
  return rows.length;
}

async function main() {
  // Reset
  await db.delete(settlementLineAgreements).where(eq(settlementLineAgreements.showId, "show_coastal_spell_dispute"));
  await db
    .update(settlementSignoffs)
    .set({ status: "pending", signedAt: null, disputeNote: null })
    .where(eq(settlementSignoffs.showId, "show_coastal_spell_dispute"));

  console.log("before:");
  console.log("  agent line agreements:  ", await countLineAgreements("agent"));
  console.log("  mariana line agreements:", await countLineAgreements("mariana"));
  console.log("  tm line agreements:     ", await countLineAgreements("tm"));

  // Sign each party via the same action the UI calls
  const { recordSettlementSignoff } = await import("../lib/v2Actions");

  console.log("\nSigning agency...");
  await recordSettlementSignoff({
    showId: "show_coastal_spell_dispute",
    party: "agency",
    action: "signed",
  });
  console.log("  → agent line agreements:  ", await countLineAgreements("agent"));

  console.log("\nSigning venue_gm...");
  await recordSettlementSignoff({
    showId: "show_coastal_spell_dispute",
    party: "venue_gm",
    action: "signed",
  });
  console.log("  → mariana line agreements:", await countLineAgreements("mariana"));

  console.log("\nSigning band...");
  await recordSettlementSignoff({
    showId: "show_coastal_spell_dispute",
    party: "band",
    action: "signed",
  });
  console.log("  → tm line agreements:     ", await countLineAgreements("tm"));

  console.log("\nDone.");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
