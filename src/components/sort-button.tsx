import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

export type SortState<K extends string> = {
  key: K;
  dir: "asc" | "desc";
} | null;

/**
 * Clickable column label for a sortable table: an up or down arrow on the
 * column being sorted, a muted up-down arrow on the others.
 */
export function SortButton<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: K;
  sort: SortState<K>;
  onSort: (key: K) => void;
}) {
  const dir = sort?.key === sortKey ? sort.dir : null;
  return (
    <button
      type="button"
      className="flex cursor-pointer items-center gap-1 select-none"
      onClick={() => onSort(sortKey)}
    >
      {label}
      {dir === "asc" ? (
        <ArrowUp className="size-3" />
      ) : dir === "desc" ? (
        <ArrowDown className="size-3" />
      ) : (
        <ArrowUpDown className="text-muted-foreground size-3" />
      )}
    </button>
  );
}
