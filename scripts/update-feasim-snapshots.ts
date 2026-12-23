/**
 * Save the feasim API's current responses as its snapshots, after reviewing
 * what changed (the snapshot test's failure lists it):
 *
 *   bun run snapshot:feasim
 *
 * Only needed when the API's own code changes a response: after a feasim
 * bump the snapshot test refreshes them itself. Prints which snapshots
 * changed, then rewrites src/lib/feasim/__snapshots__/api-responses.json.
 * Commit it with the change that caused it.
 */
import { setApiKeyLookup } from "@/lib/feasim/auth";
import { setRateLimit } from "@/lib/feasim/rate-limit";
import { refreshSnapshots } from "@/lib/feasim/snapshot-cases";

setApiKeyLookup(async (k) =>
  k === "snapshot"
    ? [{ id: 0, name: "snapshot", hostname: null, universe: "UHERO" }]
    : [],
);
// snapshots record responses, not rate-limit counts
setRateLimit(0);

console.log(await refreshSnapshots());
