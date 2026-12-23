import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { PortalSectionLabel } from "@/app/data/[universe]/components/ui/portal-card";

import { LegacyRedirect } from "./components/legacy-redirect";
import { OverviewCardView } from "./components/overview-card";
import { ARCHIVED } from "./lib/categories";
import { loadOverview } from "./lib/data";
import { categoryHref, todayHst } from "./lib/theme";

export const dynamic = "force-dynamic";

export default async function HighFrequencyOverview() {
  const cards = await loadOverview();
  const today = todayHst();
  return (
    <div className="space-y-6">
      <LegacyRedirect />
      <div>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight">
          Overview
        </h1>
        <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
          Daily and weekly data on Hawaiʻi&rsquo;s economy, compared with the
          same period a year earlier.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ category, card }) => (
          <OverviewCardView
            key={category.slug}
            category={category}
            card={card}
            today={today}
          />
        ))}
      </div>
      <section className="border-t border-neutral-200 pt-4">
        <PortalSectionLabel>Archived</PortalSectionLabel>
        <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {ARCHIVED.map((c) => (
            <li key={c.slug}>
              <Link
                href={categoryHref(c.slug)}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                {c.title}
                <ArrowRight className="size-3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
