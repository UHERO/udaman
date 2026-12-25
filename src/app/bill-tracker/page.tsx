import { OctagonAlert } from "lucide-react";

import { getBillTrackerData } from "@/actions/bill-tracker";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import BillTracker from "./bill-tracker";

export const metadata = { title: "Bill Tracker" };

export default async function BillTrackerPage() {
  const res = await getBillTrackerData();

  if (res.ok) return <BillTracker {...res.data} />;

  return (
    <Card className="mx-auto mt-10 w-full md:max-w-3xl">
      <CardHeader className="text-center">
        <CardTitle className="flex justify-center gap-x-2 text-center">
          <OctagonAlert size={24} />
          <span>Error</span>
        </CardTitle>
        <CardDescription>{res.error}</CardDescription>
      </CardHeader>
    </Card>
  );
}
