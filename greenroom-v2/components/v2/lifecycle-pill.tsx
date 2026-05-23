/**
 * LifecyclePill — single pill that summarises where this show sits on the
 * deal-annex → settlement → signed lifecycle. Derived in the page that owns
 * the data; this component just renders it.
 */

import { PlainBadge } from "@/components/ui/badge";

export type LifecycleStatus =
  | "no_annex"
  | "annex_drafted"
  | "settlement_drafted"
  | "awaiting_signoffs"
  | "dispute"
  | "settled";

export function LifecyclePill({ status }: { status: LifecycleStatus }) {
  const map: Record<
    LifecycleStatus,
    { variant: "default" | "amber" | "brand" | "rose" | "sky"; text: string }
  > = {
    no_annex: { variant: "default", text: "No annex yet" },
    annex_drafted: { variant: "sky", text: "Annex drafted" },
    settlement_drafted: { variant: "amber", text: "Settlement drafted" },
    awaiting_signoffs: { variant: "amber", text: "Awaiting sign-offs" },
    dispute: { variant: "rose", text: "Disputed" },
    settled: { variant: "brand", text: "Settled" },
  };
  const m = map[status];
  return <PlainBadge variant={m.variant}>{m.text}</PlainBadge>;
}
