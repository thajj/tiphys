import { useId, type PropsWithChildren, type ReactNode } from "react";
import { cn } from "../lib/cn";

type TooltipProps = PropsWithChildren<{
  label: ReactNode;
  description?: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "center" | "end";
  focusable?: boolean;
  className?: string;
}>;

const sideClass: Record<
  NonNullable<TooltipProps["side"]>,
  Record<NonNullable<TooltipProps["align"]>, string>
> = {
  top: {
    center: "bottom-full left-1/2 mb-1.5 -translate-x-1/2",
    end: "bottom-full right-0 mb-1.5",
  },
  right: {
    center: "left-full top-1/2 ml-2 -translate-y-1/2",
    end: "left-full bottom-0 ml-2",
  },
  bottom: {
    center: "top-full left-1/2 mt-1.5 -translate-x-1/2",
    end: "top-full right-0 mt-1.5",
  },
  left: {
    center: "right-full top-1/2 mr-2 -translate-y-1/2",
    end: "right-full bottom-0 mr-2",
  },
};

/** Lightweight hover/focus tooltip styled in Attio's crisp inverted pill style. */
export function Tooltip({
  label,
  description,
  side = "top",
  align = "center",
  focusable = false,
  className,
  children,
}: TooltipProps) {
  const tooltipId = useId();
  return (
    <span
      tabIndex={focusable ? 0 : undefined}
      aria-describedby={focusable ? tooltipId : undefined}
      className={cn(
        "group relative inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))] focus-visible:rounded-[7px]",
        className,
      )}
    >
      {children}
      <span
        id={tooltipId}
        role="tooltip"
        className={cn(
          "pointer-events-none invisible absolute z-50 rounded-[8px] bg-[rgb(var(--wb-color-cta-bg))] text-[11.5px] leading-snug tracking-[-0.005em] text-[rgb(var(--wb-color-cta-fg))] opacity-0 shadow-[0_8px_20px_rgba(0,0,0,0.2)] transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-has-[:focus-visible]:visible group-has-[:focus-visible]:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100",
          description ? "w-60 whitespace-normal px-2.5 py-2 text-left" : "whitespace-nowrap px-2 py-1 font-medium",
          sideClass[side][align],
        )}
      >
        <span className={cn("block", description && "font-semibold")}>{label}</span>
        {description ? (
          <span className="mt-0.5 block text-[11px] font-normal opacity-80">{description}</span>
        ) : null}
      </span>
    </span>
  );
}
