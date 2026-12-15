import Link from "next/link";

import { PortalCard } from "@/app/data/[universe]/components/ui/portal-card";
import { formatNum } from "@/app/data/[universe]/lib/format";
import { Sparkline } from "@/app/data/kauai/components/sparkline";

import { GEO_LABEL } from "../lib/categories";
import type { Category } from "../lib/categories";
import type { OverviewCard } from "../lib/data";
import {
  categoryHref,
  changeColor,
  formatChange,
  formatPeriod,
  isStale,
  PRIMARY,
} from "../lib/theme";
import { Freshness } from "./freshness";

export function OverviewCardView({
  category,
  card,
  today,
}: {
  category: Category;
  card: OverviewCard | null;
  today: string;
}) {
  return (
    <Link href={categoryHref(category.slug)} className="group block">
      <PortalCard className="flex h-full flex-col gap-3 p-4 transition-shadow group-hover:shadow-md">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-foreground text-sm font-semibold group-hover:text-(--portal-primary)">
              {category.title}
            </h2>
            <p className="text-muted-foreground text-xs">{category.summary}</p>
          </div>
        </div>
        {card ? (
          <>
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <div className="text-foreground text-2xl font-semibold tabular-nums">
                  {formatNum(card.last, card.decimals)}
                  <span className="text-muted-foreground ml-1 text-xs font-normal">
                    {card.units}
                  </span>
                </div>
                <div className="text-xs tabular-nums">
                  <span
                    className="font-medium"
                    style={{ color: changeColor(card.yoy) }}
                  >
                    {formatChange(card.yoy, card.change)}
                  </span>{" "}
                  <span className="text-muted-foreground">vs a year ago</span>
                </div>
              </div>
              <Sparkline
                values={card.spark}
                width={120}
                height={36}
                color={PRIMARY}
              />
            </div>
            <div className="text-muted-foreground mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
              <span>
                {[
                  card.label !== "Total" ? card.label : null,
                  GEO_LABEL[card.geo],
                  card.smoothing || null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <Freshness
                label={formatPeriod(card.lastDate, card.freq, true)}
                stale={isStale(card.lastDate, card.freq, today)}
              />
            </div>
          </>
        ) : (
          <p className="text-muted-foreground text-xs">
            Data is not available right now.
          </p>
        )}
      </PortalCard>
    </Link>
  );
}
