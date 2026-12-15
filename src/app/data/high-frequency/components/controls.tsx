"use client";

import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

export interface Option<T extends string> {
  value: T;
  label: string;
}

const LABEL =
  "text-muted-foreground text-[11px] font-semibold tracking-wider uppercase";

export function HfSegmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T | null;
  options: Option<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Field className={cn("gap-1", className)}>
      <FieldLabel className={LABEL}>{label}</FieldLabel>
      <SegmentedControl
        value={value}
        onValueChange={(v) => v && onChange(v as T)}
      >
        <SegmentedControlIndicator />
        {options.map((o) => (
          <SegmentedControlItem
            key={o.value}
            value={o.value}
            className="px-2.5 text-xs"
          >
            {o.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </Field>
  );
}

export function HfSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Field className={cn("gap-1", className)}>
      <FieldLabel className={LABEL}>{label}</FieldLabel>
      <Select
        items={options}
        value={value}
        onValueChange={(v) => v && onChange(v as T)}
      >
        <SelectTrigger className="min-w-44 text-xs">
          <SelectValue />
          <ChevronDown className="text-muted-foreground size-3.5" aria-hidden />
        </SelectTrigger>
        <SelectContent className="text-xs">
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
              <SelectItemIndicator>
                <Check className="size-3.5" aria-hidden />
              </SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
