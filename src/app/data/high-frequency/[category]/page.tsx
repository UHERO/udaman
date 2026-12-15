import { notFound } from "next/navigation";

import { CategoryView } from "../components/category-view";
import {
  getCategory,
  resolveSelection,
  selectionQuery,
} from "../lib/categories";
import { loadSelection } from "../lib/data";
import { todayHst } from "../lib/theme";

export const dynamic = "force-dynamic";

type Params = Promise<{ category: string }>;
type Search = Promise<{
  m?: string;
  geo?: string;
  freq?: string;
  adj?: string;
}>;

export async function generateMetadata({ params }: { params: Params }) {
  const { category } = await params;
  return { title: getCategory(category)?.title ?? "Not found" };
}

export default async function HighFrequencyCategoryPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Search;
}) {
  const [{ category: slug }, search] = await Promise.all([
    params,
    searchParams,
  ]);
  const category = getCategory(slug);
  if (!category) notFound();
  const selection = resolveSelection(category, search);
  const data = await loadSelection(selection);
  return (
    <CategoryView
      key={`${slug}${selectionQuery(category, selection)}`}
      category={category}
      selection={selection}
      data={data}
      today={todayHst()}
    />
  );
}
