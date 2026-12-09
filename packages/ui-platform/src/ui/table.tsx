import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "../lib/cn";

export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="relative w-full overflow-auto">
      <table
        className={cn("w-full caption-bottom border-collapse text-[13px]", className)}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn(
        "[&_tr]:border-b [&_tr]:border-[rgb(var(--wb-color-border-hairline))]",
        className,
      )}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody
      className={cn("bg-[rgb(var(--wb-color-bg-surface))]", className)}
      {...props}
    />
  );
}

export function TableRow({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        "h-10 border-b border-[rgb(var(--wb-color-border-hairline))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] data-[state=selected]:bg-[rgb(var(--wb-color-accent-primary)/0.07)]",
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "h-9 whitespace-nowrap border-r border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-3 text-left align-middle text-[12px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-secondary))] last:border-r-0",
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn(
        "whitespace-nowrap border-r border-[rgb(var(--wb-color-border-hairline))] px-3 py-2 align-middle text-[13px] tracking-[-0.005em] text-[rgb(var(--wb-color-text-primary))] last:border-r-0",
        className,
      )}
      {...props}
    />
  );
}
