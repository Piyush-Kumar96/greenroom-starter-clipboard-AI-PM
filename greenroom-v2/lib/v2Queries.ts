/**
 * Server-side queries for v2 surfaces. Venue-scoped where the new tables apply.
 *
 * The current app logs in implicitly as Mariana / The Crescent; the resolver
 * below (`getCurrentVenueId`) returns her venue. When real auth lands this
 * is the single seam that needs to change.
 */

import { db } from "@/db";
import {
  shows,
  artists,
  agents,
  agencies,
  deals,
  ticketSales,
  comps,
  expenses,
  settlements,
  venues,
  users,
  canonicalDeals,
  settlementLineAgreements,
  signoffSends,
  recoupDecisions,
  settlementSignoffs,
  type Recoup,
} from "@/db/schema";
import { desc, asc, eq, and } from "drizzle-orm";

export async function getCurrentVenueId(): Promise<string> {
  // Single-tenant placeholder. Returns The Crescent's id. When real auth lands
  // this is the single seam that resolves venue scope from the session.
  const v = await db.select({ id: venues.id }).from(venues).limit(1);
  return v[0]?.id ?? "venue_crescent";
}

export async function getCurrentUserId(): Promise<string | null> {
  // Mariana is the seeded booker; no auth in the case-study product.
  const u = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, "booker"))
    .limit(1);
  return u[0]?.id ?? null;
}

export type ShowBundle = NonNullable<Awaited<ReturnType<typeof getShowBundle>>>;

/** All the data the v2 settle screen needs in one fetch. */
export async function getShowBundle(showId: string) {
  const rows = await db
    .select({
      show: shows,
      artist: artists,
      agent: agents,
      agency: agencies,
      deal: deals,
      settlement: settlements,
      venue: venues,
      canonicalDeal: canonicalDeals,
    })
    .from(shows)
    .leftJoin(artists, eq(shows.artistId, artists.id))
    .leftJoin(agents, eq(artists.agentId, agents.id))
    .leftJoin(agencies, eq(agents.agencyId, agencies.id))
    .leftJoin(deals, eq(deals.showId, shows.id))
    .leftJoin(settlements, eq(settlements.showId, shows.id))
    .leftJoin(venues, eq(shows.venueId, venues.id))
    .leftJoin(canonicalDeals, eq(canonicalDeals.showId, shows.id))
    .where(eq(shows.id, showId));

  if (rows.length === 0) return null;
  const r = rows[0];

  const [ts, ex, cs, agreements, sends, recoupDecs, partySignoffs] =
    await Promise.all([
      db
        .select()
        .from(ticketSales)
        .where(eq(ticketSales.showId, showId))
        .orderBy(desc(ticketSales.capturedAt)),
      db
        .select()
        .from(expenses)
        .where(eq(expenses.showId, showId))
        .orderBy(asc(expenses.enteredAt)),
      db.select().from(comps).where(eq(comps.showId, showId)),
      db
        .select()
        .from(settlementLineAgreements)
        .where(eq(settlementLineAgreements.showId, showId))
        .orderBy(asc(settlementLineAgreements.at)),
      db
        .select()
        .from(signoffSends)
        .where(eq(signoffSends.showId, showId))
        .orderBy(desc(signoffSends.sentAt)),
      db
        .select()
        .from(recoupDecisions)
        .where(eq(recoupDecisions.showId, showId))
        .orderBy(desc(recoupDecisions.decidedAt)),
      db
        .select()
        .from(settlementSignoffs)
        .where(eq(settlementSignoffs.showId, showId))
        .orderBy(asc(settlementSignoffs.createdAt)),
    ]);

  let recoups: Recoup[] = [];
  if (r.settlement?.recoupsJson) {
    try {
      const v = JSON.parse(r.settlement.recoupsJson);
      if (Array.isArray(v)) recoups = v;
    } catch {}
  }

  return {
    ...r,
    ticketSales: ts,
    expenses: ex,
    comps: cs,
    recoups,
    lineAgreements: agreements,
    signoffSends: sends,
    recoupDecisions: recoupDecs,
    partySignoffs,
  };
}

/** Look up a show by sign-off live-link token. Used by the public /sign/[token] page. */
export async function getShowByLiveLinkToken(token: string) {
  const send = await db
    .select()
    .from(signoffSends)
    .where(eq(signoffSends.liveLinkToken, token))
    .limit(1);
  if (send.length === 0) return null;
  const bundle = await getShowBundle(send[0].showId);
  if (!bundle) return null;
  return { ...bundle, sendRecord: send[0] };
}

/** Latest open sign-off send for this show, if any. */
export async function getLatestOpenSend(showId: string, kind: "deal_annex" | "settlement") {
  const rows = await db
    .select()
    .from(signoffSends)
    .where(and(eq(signoffSends.showId, showId), eq(signoffSends.kind, kind)))
    .orderBy(desc(signoffSends.sentAt))
    .limit(1);
  return rows[0] ?? null;
}
