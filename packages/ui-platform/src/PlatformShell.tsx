import { useEffect, useId, useRef, type KeyboardEvent, type PropsWithChildren, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "./lib/cn";
import { Button } from "./ui/button";
import { Tooltip } from "./ui/tooltip";

export type PlatformRailItem = {
  id: string;
  label: string;
  icon: ReactNode;
  active?: boolean;
  onClick?: () => void;
};

export type PlatformWorkspaceTab = {
  id: string;
  label: string;
  icon?: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
};

export type PlatformInspectorTab = {
  id: string;
  label: string;
  icon?: ReactNode;
  hidden?: boolean;
};

export function PlatformPreviewFrame({
  rail,
  contentHasMain,
  topbar,
  children,
}: PropsWithChildren<{
  rail: ReactNode;
  contentHasMain?: boolean;
  topbar?: ReactNode;
}>) {
  return (
    <div className="wb-workspace relative flex h-full min-h-0 w-full min-w-0 overflow-hidden text-[rgb(var(--wb-color-text-primary))]">
      <div data-testid="platform-preview-rail" className="wb-rail flex h-full min-h-0 shrink-0">
        {rail}
      </div>
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {topbar ? (
          <div data-testid="platform-preview-topbar" className="shrink-0">
            {topbar}
          </div>
        ) : null}
        <div role={contentHasMain ? undefined : "main"} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  );
}

export function PlatformRail(props: {
  brand: ReactNode;
  brandSurface?: "accent" | "plain";
  items: PlatformRailItem[];
  footerItems?: PlatformRailItem[];
}) {
  const navigationId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const rail = useRef<HTMLElement>(null);

  useEffect(() => {
    const phone = window.matchMedia?.("(max-width: 639px)");
    const switchLayout = () => {
      if (phone.matches) {
        if (rail.current?.contains(document.activeElement)) toggle.current?.focus();
      } else {
        if (menu.current?.matches(":popover-open")) menu.current.hidePopover();
        else if (document.activeElement !== toggle.current) return;
        rail.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
      }
    };
    phone?.addEventListener("change", switchLayout);
    return () => phone?.removeEventListener("change", switchLayout);
  }, []);

  const navigate = (event: KeyboardEvent<HTMLElement>) => {
    const items = [...event.currentTarget.querySelectorAll("button")];
    const index = items.indexOf(event.target as HTMLButtonElement);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowDown": next = (index + 1) % items.length; break;
      case "ArrowUp": next = (index + items.length - 1) % items.length; break;
      case "Home": next = 0; break;
      case "End": next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    items[next].focus();
  };

  const renderRailItem = (item: PlatformRailItem) => (
    <Tooltip key={item.id} label={item.label} side="right">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={item.onClick}
        data-testid={`platform-rail-item-${item.id}`}
        aria-label={item.label}
        aria-current={item.active ? "page" : undefined}
        className={cn(
          "relative h-8 w-8 max-[539px]:h-11 max-[539px]:w-11 rounded-[8px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--wb-color-accent-primary))]",
          item.active
            ? "border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control hover:bg-[rgb(var(--wb-color-bg-surface))] hover:text-[rgb(var(--wb-color-text-primary))]"
            : "text-[rgb(var(--wb-color-text-secondary))] hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]",
        )}
      >
        {item.icon}
      </Button>
    </Tooltip>
  );

  return (
    <>
      <Button
        ref={toggle}
        aria-label="Workspace navigation"
        variant="ghost"
        size="icon"
        className="wb-rail-toggle"
        popoverTarget={navigationId}
      >
        <Menu size={18} />
      </Button>
      <nav
        ref={menu}
        id={navigationId}
        popover="auto"
        aria-label="Workspace"
        onToggle={event => {
          if (event.currentTarget.matches(":popover-open")) event.currentTarget.querySelector("button")?.focus();
        }}
        onKeyDown={navigate}
        onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== toggle.current) {
            event.currentTarget.hidePopover();
          }
        }}
        className="wb-rail-menu m-0 w-48 rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] p-1 wb-shadow-popover">
        {[...props.items, ...(props.footerItems ?? [])].map(item => (
          <Button
            key={item.id}
            variant="ghost"
            aria-current={item.active ? "page" : undefined}
            className="!h-11 w-full !justify-start gap-3"
            onClick={() => {
              menu.current?.hidePopover();
              toggle.current?.focus();
              item.onClick?.();
            }}>
            {item.icon} {item.label}
          </Button>
        ))}
      </nav>
      <aside ref={rail} className="flex h-full min-h-0 relative z-40 w-12 flex-col items-center border-r border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))]">
        <div className="flex h-12 w-full shrink-0 items-center justify-center border-b border-[rgb(var(--wb-color-border-hairline))]">
          <div
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-[7px]",
              props.brandSurface === "plain"
                ? "bg-transparent text-[rgb(var(--wb-color-text-primary))]"
                : "bg-[rgb(var(--wb-color-accent-primary))] text-white",
            )}
          >
            {props.brand}
          </div>
        </div>

        <nav aria-label="Workspace" className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 py-2.5">
          {props.items.map(renderRailItem)}
        </nav>

        {props.footerItems && props.footerItems.length > 0 ? (
          <div className="flex w-full shrink-0 flex-col items-center gap-1 border-t border-[rgb(var(--wb-color-border-hairline))] py-2.5">
            {props.footerItems.map(renderRailItem)}
          </div>
        ) : null}
      </aside>
    </>
  );
}

export function PlatformTopbar(props: {
  breadcrumbs: ReactNode;
  center?: ReactNode;
  environment?: ReactNode;
  search?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <nav aria-label="Workflow workspace" className="grid shrink-0 max-[539px]:gap-x-1 max-[539px]:gap-y-1 max-[539px]:py-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))] px-2 py-2 sm:px-3.5 min-[768px]:h-12 min-[768px]:grid-cols-[minmax(0,1fr)_auto_auto] min-[1120px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] min-[768px]:py-0">
      <div className="flex w-full min-w-0 items-center">{props.breadcrumbs}</div>
      <div className="max-[767px]:col-span-2 max-[767px]:row-start-2 justify-self-center">{props.center}</div>
      <div className="flex shrink-0 items-center justify-end justify-self-end gap-1.5">
        {props.environment}
        {props.search}
        {props.actions}
      </div>
    </nav>
  );
}

export function handleTabListKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not(:disabled):not([aria-disabled="true"])'));
  const current = tabs.indexOf(event.target as HTMLElement);
  if (current < 0) return;
  let next: number;
  switch (event.key) {
    case "ArrowLeft": next = (current + tabs.length - 1) % tabs.length; break;
    case "ArrowRight": next = (current + 1) % tabs.length; break;
    case "Home": next = 0; break;
    case "End": next = tabs.length - 1; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  tabs[next].focus();
  if (next !== current) tabs[next].click();
}

export function PlatformSegmentedTabs(props: { tabs: PlatformWorkspaceTab[] }) {
  return (
    <div
      data-testid="workflow-workspace-tabs"
      role="tablist"
      aria-label="Workspace views"
      onKeyDown={handleTabListKeyDown}
      className="inline-flex h-8 max-[539px]:h-[50px] items-center rounded-[8px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface-subtle))] p-0.5"
    >
      {props.tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={Boolean(tab.active)}
          tabIndex={tab.active ? 0 : -1}
          disabled={tab.disabled}
          onClick={tab.onClick}
          className={cn(
            "inline-flex h-[26px] max-[539px]:h-11 items-center gap-1.5 rounded-[6px] px-3 text-[12.5px] font-medium tracking-[-0.01em] transition-[background-color,color,box-shadow] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[rgb(var(--wb-color-accent-primary))] disabled:opacity-45",
            tab.active
              ? "bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control"
              : "text-[rgb(var(--wb-color-text-secondary))] hover:text-[rgb(var(--wb-color-text-primary))]",
          )}
        >
          {tab.icon}
          <span>{tab.label}</span>
        </button>
      ))}
    </div>
  );
}

export function PlatformSectionHeader(props: {
  eyebrow?: string;
  icon?: ReactNode;
  iconSurface?: "accent" | "plain";
  title: string;
  subtitle?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))]">
      <div className="flex h-12 min-w-0 items-center gap-3 px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          {props.icon ? (
            <div
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px]",
                props.iconSurface === "plain"
                  ? "p-0 text-[rgb(var(--wb-color-text-secondary))]"
                  : "border border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]",
              )}
            >
              {props.icon}
            </div>
          ) : null}
          <div className="min-w-0 flex-1 overflow-hidden">
            {props.eyebrow ? (
              <div className="truncate text-[11px] font-medium text-[rgb(var(--wb-color-text-muted))]">
                {props.eyebrow}
              </div>
            ) : null}
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">
                {props.title}
              </h1>
              {props.meta ? (
                <div className="hidden min-w-0 items-center gap-1.5 text-xs text-[rgb(var(--wb-color-text-secondary))] sm:flex">
                  {props.meta}
                </div>
              ) : null}
            </div>
            {props.subtitle ? (
              <div className="truncate text-xs text-[rgb(var(--wb-color-text-secondary))]">
                {props.subtitle}
              </div>
            ) : null}
          </div>
        </div>
        {props.actions ? (
          <div className="flex shrink-0 items-center gap-1.5">{props.actions}</div>
        ) : null}
      </div>
      {props.footer ? (
        <div className="border-t border-[rgb(var(--wb-color-border-hairline))] px-2">{props.footer}</div>
      ) : null}
    </section>
  );
}

export function PlatformInspectorFrame({
  tabs,
  activeTab,
  onTabChange,
  onClose,
  children,
  width,
  className,
}: PropsWithChildren<{
  tabs: PlatformInspectorTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onClose?: () => void;
  width?: string | number;
  className?: string;
}>) {
  const visibleTabs = tabs.filter((tab) => !tab.hidden);

  return (
    <aside
      data-testid="workflow-inspector"
      className={cn(
        "flex min-w-0 shrink-0 flex-col overflow-hidden border-l border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))] shadow-[-8px_0_24px_rgba(24,39,75,0.06)]",
        className,
      )}
      style={{ width: width ?? "min(100%, 24rem)", maxWidth: "100%" }}
    >
      <div className="wb-inspector-tabs flex h-11 shrink-0 items-center justify-between border-b border-[rgb(var(--wb-color-border-hairline))] px-2.5">
        <div className="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto no-scrollbar">
          {visibleTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`inspector-tab-${tab.id}`}
                aria-pressed={isActive}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  "relative inline-flex h-full shrink-0 items-center gap-1.5 px-2.5 text-[13px] font-medium tracking-[-0.01em] transition-colors",
                  isActive
                    ? "text-[rgb(var(--wb-color-text-primary))]"
                    : "text-[rgb(var(--wb-color-text-muted))] hover:text-[rgb(var(--wb-color-text-primary))]",
                )}
              >
                <span className={cn("max-[359px]:hidden", isActive ? "text-[rgb(var(--wb-color-accent-primary))]" : "opacity-80")}>
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
                {isActive ? (
                  <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[rgb(var(--wb-color-text-primary))]" />
                ) : null}
              </button>
            );
          })}
        </div>
        {onClose ? (
          <Tooltip label="Close inspector" side="left">
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onClose}
              className="ml-1 text-[rgb(var(--wb-color-text-muted))]"
              aria-label="Close inspector"
            >
              <X size={15} />
            </Button>
          </Tooltip>
        ) : null}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
    </aside>
  );
}

const badgeToneClass = {
  default:
    "border-[rgb(var(--wb-node-slate-border))] bg-[rgb(var(--wb-node-slate-bg))] text-[rgb(var(--wb-node-slate-fg))]",
  success:
    "border-[rgb(var(--wb-node-green-border))] bg-[rgb(var(--wb-node-green-bg))] text-[rgb(var(--wb-node-green-fg))]",
  warning:
    "border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] text-[rgb(var(--wb-node-amber-fg))]",
  danger:
    "border-[rgb(var(--wb-color-status-error)/0.28)] bg-[rgb(var(--wb-color-status-error)/0.1)] text-[rgb(var(--wb-color-status-error))]",
  info:
    "border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]",
} as const;

const badgeDotClass = {
  default: "bg-[rgb(var(--wb-color-text-muted))]",
  success: "bg-[rgb(var(--wb-color-status-success))]",
  warning: "bg-[rgb(var(--wb-color-status-warning))]",
  danger: "bg-[rgb(var(--wb-color-status-error))]",
  info: "bg-[rgb(var(--wb-color-status-info))]",
} as const;

export function PlatformStatusBadge(props: {
  children: ReactNode;
  tone?: keyof typeof badgeToneClass;
  pulse?: boolean;
  dot?: boolean;
}) {
  const tone = props.tone ?? "default";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] border px-1.5 py-[2px] text-[11.5px] font-medium leading-4 tracking-[-0.01em]",
        badgeToneClass[tone],
        props.pulse && "animate-pulse",
      )}
    >
      {props.dot ? (
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", badgeDotClass[tone])} />
      ) : null}
      {props.children}
    </span>
  );
}

export function PlatformEmptyState(props: {
  icon?: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-base)/0.65)] px-6 py-8 text-center">
      {props.icon ? (
        <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-secondary))] wb-shadow-control">
          {props.icon}
        </div>
      ) : null}
      <div className="max-w-sm">
        <h2 className="mb-1 text-[14px] font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">
          {props.title}
        </h2>
        <p className="text-[13px] leading-relaxed text-[rgb(var(--wb-color-text-secondary))]">
          {props.body}
        </p>
      </div>
      {props.action}
    </div>
  );
}
