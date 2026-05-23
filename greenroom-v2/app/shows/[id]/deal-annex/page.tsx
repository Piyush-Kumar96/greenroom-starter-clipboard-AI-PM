/**
 * The deal annex moved inline onto the show details page. This route just
 * redirects there so old links don't 404.
 */

import { redirect } from "next/navigation";

export default async function DealAnnexRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/shows/${id}#deal-annex`);
}
