import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "../lib/cn";

const BASE_BUTTON_CLASSES =
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[13px] font-medium tracking-[-0.01em] transition-[background-color,border-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.32)] focus-visible:ring-offset-1 focus-visible:ring-offset-[rgb(var(--wb-color-bg-surface))] disabled:pointer-events-none disabled:opacity-45";

const VARIANT_CLASSES = {
  default:
    "border border-[rgb(var(--wb-color-accent-primary-hover)/0.35)] bg-[rgb(var(--wb-color-accent-primary))] text-white shadow-[0_1px_2px_rgba(38,109,240,0.24)] hover:bg-[rgb(var(--wb-color-accent-primary-hover))]",
  outline:
    "border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control hover:border-[rgb(var(--wb-color-border-strong))] hover:bg-[rgb(var(--wb-color-bg-surface-hover))]",
  ghost:
    "border border-transparent text-[rgb(var(--wb-color-text-secondary))] hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]",
  danger:
    "border border-[rgb(var(--wb-color-status-error)/0.35)] bg-[rgb(var(--wb-color-status-error))] text-white shadow-[0_1px_2px_rgba(206,46,75,0.2)] hover:bg-[rgb(var(--wb-color-status-error)/0.9)]",
  warning:
    "border border-[rgb(var(--wb-color-status-warning)/0.35)] bg-[rgb(var(--wb-color-status-warning))] text-white hover:bg-[rgb(var(--wb-color-status-warning)/0.9)]",
} as const;

const SIZE_CLASSES = {
  default: "h-8 px-3",
  sm: "h-7 px-2.5 text-xs",
  icon: "h-8 w-8 p-0",
  "icon-sm": "h-7 w-7 p-0",
} as const;

export type ButtonVariant = keyof typeof VARIANT_CLASSES;
export type ButtonSize = keyof typeof SIZE_CLASSES;

export function buttonVariants(options?: {
  variant?: ButtonVariant | null;
  size?: ButtonSize | null;
  className?: string;
}) {
  const variant = options?.variant ?? "default";
  const size = options?.size ?? "default";
  return cn(
    BASE_BUTTON_CLASSES,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    options?.className,
  );
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant | null;
  size?: ButtonSize | null;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  ),
);
Button.displayName = "Button";
