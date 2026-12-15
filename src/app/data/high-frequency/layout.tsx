import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { HfMobileNav, HfSidebar } from "./components/hf-nav";
import { HF_BASE, HF_CSS_VARS } from "./lib/theme";

import "./ui-sdk.css";

export const metadata: Metadata = {
  title: {
    default: "Hawaiʻi High Frequency Economic Data",
    template: "%s · Hawaiʻi High Frequency Economic Data",
  },
  description:
    "Daily and weekly indicators of Hawaiʻi's economy (passenger arrivals, unemployment claims, bankruptcies, job postings and more) from the University of Hawaiʻi Economic Research Organization (UHERO).",
};

/** /data/high-frequency: custom dashboard (static segment; shadows [universe]). */
export default function HighFrequencyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      className="data-portal hf-ui text-foreground flex min-h-svh flex-col bg-neutral-100"
      style={HF_CSS_VARS}
    >
      <header className="sticky top-0 z-20 h-14 border-b border-neutral-200 bg-white">
        <div className="flex h-full items-center gap-3 px-4 md:px-6">
          <HfMobileNav />
          <Link href={HF_BASE} className="min-w-0 flex-1">
            <div className="truncate text-base font-semibold tracking-tight text-(--portal-primary) md:text-lg">
              Hawaiʻi High Frequency Economic Data
            </div>
          </Link>
          <Link
            href="/data"
            className="text-muted-foreground hover:text-foreground hidden text-xs sm:block"
          >
            UHERO Data Portal
          </Link>
          <a
            href="https://uhero.hawaii.edu/uhero-analytics/"
            target="_blank"
            rel="noreferrer"
            title="Built by UHERO Analytics"
            className="relative h-8 w-[66px] shrink-0"
          >
            <Image
              src="/data-portal/uhero/Analytics_Logo.svg"
              alt="UHERO Analytics"
              fill
              sizes="66px"
              className="object-contain"
            />
          </a>
        </div>
      </header>
      <div className="flex flex-1">
        <HfSidebar />
        <main className="min-w-0 flex-1 p-4 md:p-6">
          <div className="mx-auto max-w-[1200px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
