"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import {
  Drawer,
  DrawerBackdrop,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import { Archive, ChevronDown, LayoutGrid, Menu } from "lucide-react";

import { cn } from "@/lib/utils";

import { ARCHIVED, LIVE } from "../lib/categories";
import type { Category } from "../lib/categories";
import { categoryHref, HF_BASE } from "../lib/theme";

function useActiveSlug() {
  const pathname = usePathname();
  const rest = pathname.split(`${HF_BASE}/`)[1];
  return rest ? rest.split("/")[0] : null;
}

function NavLink({
  href,
  active,
  onNavigate,
  children,
}: {
  href: string;
  active: boolean;
  onNavigate?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2 border-l-[3px] px-4 py-2 text-[13px] transition-colors",
        active
          ? "border-(--portal-primary) bg-neutral-100 font-semibold text-(--portal-primary)"
          : "text-foreground border-transparent hover:bg-neutral-50",
      )}
    >
      {children}
    </Link>
  );
}

function CategoryLinks({
  list,
  active,
  onNavigate,
}: {
  list: Category[];
  active: string | null;
  onNavigate?: () => void;
}) {
  return list.map((c) => (
    <NavLink
      key={c.slug}
      href={categoryHref(c.slug)}
      active={c.slug === active}
      onNavigate={onNavigate}
    >
      {c.title}
    </NavLink>
  ));
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const active = useActiveSlug();
  const archivedActive = ARCHIVED.some((c) => c.slug === active);
  return (
    <nav aria-label="Indicators" className="flex flex-col py-2">
      <NavLink href={HF_BASE} active={!active} onNavigate={onNavigate}>
        <LayoutGrid className="size-3.5" aria-hidden />
        Overview
      </NavLink>
      <div className="text-muted-foreground px-4 pt-4 pb-1 text-[11px] font-semibold tracking-wider uppercase">
        Indicators
      </div>
      <CategoryLinks list={LIVE} active={active} onNavigate={onNavigate} />
      <Collapsible defaultOpen={archivedActive} className="mt-4 border-t pt-2">
        <CollapsibleTrigger className="text-muted-foreground hover:text-foreground flex w-full items-center gap-2 px-4 py-2 text-[11px] font-semibold tracking-wider uppercase">
          <Archive className="size-3.5" aria-hidden />
          Archived
          <ChevronDown className="size-3.5" aria-hidden />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <CategoryLinks
            list={ARCHIVED}
            active={active}
            onNavigate={onNavigate}
          />
        </CollapsiblePanel>
      </Collapsible>
    </nav>
  );
}

export function HfSidebar() {
  return (
    <aside className="hidden w-56 shrink-0 border-r border-neutral-200 bg-white md:block">
      <div className="sticky top-14">
        <NavList />
      </div>
    </aside>
  );
}

export function HfMobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <Drawer side="left" open={open} onOpenChange={setOpen} preventEdgeSwipe>
      <DrawerTrigger
        aria-label="Indicators menu"
        className="-ml-2 flex size-9 items-center justify-center text-(--portal-primary) md:hidden"
      >
        <Menu className="size-5" />
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent className="w-72 max-w-[85vw] overflow-y-auto">
        <DrawerTitle className="px-4 pt-4 text-sm font-semibold">
          Hawaiʻi High Frequency Data
        </DrawerTitle>
        <NavList onNavigate={() => setOpen(false)} />
      </DrawerContent>
    </Drawer>
  );
}
