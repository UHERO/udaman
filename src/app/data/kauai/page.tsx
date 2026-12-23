import { RecoveryView } from "./components/recovery-view";
import { loadRecoveryData } from "./lib/recovery";

export const dynamic = "force-dynamic";

export const metadata = { title: "Lowell Recovery" };

/** /data/kauai — the default tab: Hurricane Lowell recovery indicators. */
export default async function KauaiPage() {
  return <RecoveryView data={await loadRecoveryData()} />;
}
