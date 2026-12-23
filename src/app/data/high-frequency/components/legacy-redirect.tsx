"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { categoryForLegacy } from "../lib/categories";
import { categoryHref } from "../lib/theme";

/**
 * The Angular dashboard used hash routing (`/high-frequency-dashboard/#/?cat=PassengerCount`).
 * proxy.ts redirects the path here and the browser keeps the fragment, which only the client sees.
 */
export function LegacyRedirect() {
  const router = useRouter();
  useEffect(() => {
    const m = window.location.hash.match(/[?&]cat=([^&]+)/);
    if (!m) return;
    const c = categoryForLegacy(decodeURIComponent(m[1]));
    router.replace(c ? categoryHref(c.slug) : window.location.pathname);
  }, [router]);
  return null;
}
