"use client";

import { useState } from "react";
import { BookText, Plus, TextSearch, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  SearchTerm,
  TermMode,
  TermOperator,
} from "@/core/bill-tracker/types";
import { cn } from "@/lib/utils";

const NEXT_MODE: Record<TermMode, TermMode> = {
  optional: "required",
  required: "excluded",
  excluded: "optional",
};

const MODE_LABEL: Record<TermMode, string> = {
  optional: "±",
  required: "+",
  excluded: "−",
};

const MODE_TITLE: Record<TermMode, string> = {
  optional: "Optional: click to require",
  required: "Required: click to exclude",
  excluded: "Excluded: click to make optional",
};

const CHIP: Record<TermMode, string> = {
  optional: "bg-background",
  required: "border-ublue/50 bg-ublue/5 text-ublue",
  excluded: "bg-muted text-muted-foreground line-through",
};

/** Search term chips: click the sign to cycle optional → required → excluded. */
export function QueryChips({
  terms,
  onTermsChange,
  disabled,
}: {
  terms: SearchTerm[];
  onTermsChange: (terms: SearchTerm[]) => void;
  /** Greyed out while an advanced query overrides the chips */
  disabled?: boolean;
}) {
  const [newTerm, setNewTerm] = useState("");

  const update = (idx: number, patch: Partial<SearchTerm>) =>
    onTermsChange(terms.map((t, i) => (i === idx ? { ...t, ...patch } : t)));

  const addTerm = () => {
    const value = newTerm.trim().replace(/"/g, "");
    if (!value) return;
    onTermsChange([...terms, { value, mode: "optional", operator: "OR" }]);
    setNewTerm("");
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-1.5 gap-y-2",
        disabled && "pointer-events-none opacity-50",
      )}
      aria-disabled={disabled}
    >
      {terms.map((term, idx) => {
        const next = terms[idx + 1];
        return (
          <div
            key={`${term.value}-${idx}`}
            className="flex items-center gap-1.5"
          >
            <div
              className={cn(
                "flex h-8 items-center gap-1 rounded-md border pr-1 pl-0.5 text-xs shadow-xs",
                CHIP[term.mode],
              )}
            >
              <button
                type="button"
                title={MODE_TITLE[term.mode]}
                aria-label={`${term.value}: ${MODE_TITLE[term.mode]}`}
                onClick={() => update(idx, { mode: NEXT_MODE[term.mode] })}
                className="hover:bg-accent w-6 cursor-pointer rounded py-1 text-center font-semibold"
              >
                {MODE_LABEL[term.mode]}
              </button>
              <span className="pr-0.5">{term.value}</span>
              <button
                type="button"
                title="Remove term"
                aria-label={`Remove ${term.value}`}
                onClick={() => onTermsChange(terms.filter((_, i) => i !== idx))}
                className="text-muted-foreground hover:text-foreground cursor-pointer rounded p-0.5"
              >
                <X className="size-3" />
              </button>
            </div>
            {next && (
              <Select
                value={term.operator ?? "OR"}
                onValueChange={(v) =>
                  update(idx, { operator: v as TermOperator })
                }
                // +/- terms carry their own prefix; no operator goes before them
                disabled={next.mode !== "optional"}
              >
                <SelectTrigger
                  className="text-muted-foreground w-[70px] cursor-pointer text-[11px] font-medium"
                  aria-label={`Operator after ${term.value}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["OR", "AND", "ADJ", "NEAR"] as const).map((op) => (
                    <SelectItem key={op} value={op} className="cursor-pointer">
                      {op}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        );
      })}
      <form
        className="flex items-center"
        onSubmit={(e) => {
          e.preventDefault();
          addTerm();
        }}
      >
        <div className="relative">
          <Input
            value={newTerm}
            onChange={(e) => setNewTerm(e.target.value)}
            placeholder="Add a term"
            aria-label="Add a search term"
            className="h-8 w-40 pr-8 text-xs"
          />
          <button
            type="submit"
            title="Add term"
            aria-label="Add term"
            className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 -translate-y-1/2 cursor-pointer rounded p-0.5"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </form>
    </div>
  );
}

/** Button + dialog for writing a raw LegiScan full-text query. */
export function AdvancedQueryButton({
  value,
  onChange,
}: {
  value: string;
  onChange: (q: string) => void;
}) {
  const active = value.trim().length > 0;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "cursor-pointer",
            active && "border-uorange text-amber-800 dark:text-amber-300",
          )}
        >
          <TextSearch className="size-4" />
          {active ? "Advanced query on" : "Advanced query"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl [&_[data-slot=dialog-close]]:cursor-pointer">
        <DialogHeader>
          <DialogTitle>Advanced query</DialogTitle>
          <DialogDescription>
            Write a LegiScan full-text query directly. While it&apos;s filled
            in, it replaces the search terms.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <Input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={`(UHERO OR economics) AND "working group"`}
            aria-label="Advanced query"
            autoFocus
          />
          <dl className="bg-muted/50 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md border p-3 text-xs">
            <dt className="font-semibold">AND · OR · NOT</dt>
            <dd className="text-muted-foreground">
              Boolean logic; group with parentheses
            </dd>
            <dt className="font-semibold">+term · -term</dt>
            <dd className="text-muted-foreground">
              Must appear · must not appear
            </dd>
            <dt className="font-semibold">ADJ</dt>
            <dd className="text-muted-foreground">
              Terms in order, close together
            </dd>
            <dt className="font-semibold">NEAR</dt>
            <dd className="text-muted-foreground">Close together, any order</dd>
          </dl>
        </div>
        <DialogFooter className="sm:justify-between">
          <a
            href="https://legiscan.com/fulltext-search"
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground inline-flex items-center gap-1 text-xs hover:underline"
          >
            <BookText className="size-3.5" />
            LegiScan search syntax
          </a>
          {active && (
            <Button
              variant="ghost"
              size="sm"
              className="cursor-pointer"
              onClick={() => onChange("")}
            >
              Clear query
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
