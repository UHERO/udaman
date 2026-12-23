import type { NextRequest } from "next/server";

import { defaultsResponse, handle } from "@/lib/feasim/run";

/**
 * GET /api/feasim/defaults[?program=tod] — each pathway's default
 * assumptions and the levers the run/compare endpoints accept. An unknown
 * program is a 400, like everywhere else.
 */
export function GET(request: NextRequest) {
  return handle(() => defaultsResponse(request.nextUrl.searchParams));
}
