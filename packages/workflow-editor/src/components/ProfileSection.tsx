import type { ReactNode } from "react";
import {
  Activity,
  Bell,
  Check,
  CheckCircle2,
  GitBranch,
  MoonStar,
  SunMedium,
  Terminal,
  XCircle,
} from "lucide-react";
import type {
  BrowserNotificationCategory,
  BrowserNotificationPreferences,
} from "../platform/notificationPreferences";
import type {
  PlatformSectionRoute,
  WorkflowBuilderFeatureFlags,
  WorkflowBuilderPermissions,
} from "@tiphys/platform-sdk";
import { Button, PlatformStatusBadge, cn } from "@tiphys/ui-platform";

type ProfileHomeSection = Extract<PlatformSectionRoute, "pipelines" | "workflows">;

type ProfilePipelineView = "pipeline" | "logs";

type ProfileSectionProps = {
  workspaceId: string;
  projectId: string;
  namespaceScope: string;
  workflowName: string;
  workflowNamespace: string;
  workflowStatus: string;
  entrypoint: string;
  sessionCount: number;
  activeSessionName?: string | null;
  teamLabel?: string;
  currentTheme: "dark" | "light";
  preferredHomeSection: ProfileHomeSection;
  preferredPipelineView: ProfilePipelineView;
  featureFlags: WorkflowBuilderFeatureFlags;
  permissions: WorkflowBuilderPermissions;
  notificationPreferences: BrowserNotificationPreferences;
  notificationPermission: string;
  onThemeChange: (theme: "dark" | "light") => void;
  onPreferredHomeSectionChange: (section: ProfileHomeSection) => void;
  onPreferredPipelineViewChange: (view: ProfilePipelineView) => void;
  onNotificationPreferencesChange: (preferences: BrowserNotificationPreferences) => void;
  onRequestNotificationPermission: () => void;
  onSendTestNotification: () => void;
};

const cardClassName =
  "rounded-xl border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))] p-5 wb-shadow-e1";
const cardTitleClassName =
  "text-[14px] font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]";
const cardSubtitleClassName = "mt-0.5 text-[12.5px] text-[rgb(var(--wb-color-text-secondary))]";
const groupLabelClassName =
  "text-[12px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-secondary))]";
const dividerClassName = "border-t border-[rgb(var(--wb-color-border-hairline))]";

function Chip(props: { children: ReactNode; title?: string }) {
  return (
    <span
      title={props.title}
      className="inline-flex max-w-[260px] items-center truncate rounded-[7px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] px-2 py-0.5 text-[11.5px] font-medium text-[rgb(var(--wb-color-text-secondary))]"
    >
      <span className="truncate">{props.children}</span>
    </span>
  );
}

function PreferenceOption(props: {
  active: boolean;
  icon: ReactNode;
  label: string;
  description: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-pressed={props.active}
      disabled={props.disabled}
      className={cn(
        "flex min-w-0 flex-1 items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-left transition-[background-color,border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.3)] disabled:opacity-50",
        props.active
          ? "border-[rgb(var(--wb-color-accent-primary))] bg-[rgb(var(--wb-node-blue-bg))] shadow-[0_0_0_1px_rgb(var(--wb-color-accent-primary)/0.25)]"
          : "border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] hover:border-[rgb(var(--wb-color-border-strong))] hover:bg-[rgb(var(--wb-color-bg-base))]",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border",
          props.active
            ? "border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-accent-primary))]"
            : "border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] text-[rgb(var(--wb-color-text-secondary))]",
        )}
      >
        {props.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">
            {props.label}
          </span>
          {props.active ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--wb-color-accent-primary))] text-white">
              <Check size={10} strokeWidth={3} />
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-[12px] leading-snug text-[rgb(var(--wb-color-text-muted))]">
          {props.description}
        </span>
      </span>
    </button>
  );
}

function ContextRow(props: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[rgb(var(--wb-color-border-hairline))] py-2.5 last:border-b-0">
      <span className="text-[12.5px] text-[rgb(var(--wb-color-text-secondary))]">{props.label}</span>
      <span
        className={cn(
          "max-w-[60%] break-words text-right text-[12.5px] font-medium text-[rgb(var(--wb-color-text-primary))]",
          props.mono && "font-mono text-[12px]",
        )}
      >
        {props.value}
      </span>
    </div>
  );
}

export function ProfileSection(props: ProfileSectionProps) {
  const toggleNotificationCategory = (category: BrowserNotificationCategory) => {
    props.onNotificationPreferencesChange({
      ...props.notificationPreferences,
      categories: {
        ...props.notificationPreferences.categories,
        [category]: !props.notificationPreferences.categories[category],
      },
    });
  };

  const capabilityItems = [
    {
      label: "Workflow edits",
      enabled: props.permissions.canEditWorkflow,
    },
    {
      label: "Workflow submit",
      enabled: props.permissions.canSubmitWorkflow,
    },
    {
      label: "AI assistant",
      enabled: props.featureFlags.aiAssistant && props.permissions.canUseAI,
    },
    {
      label: "Execution logs",
      enabled: props.permissions.canViewLogs,
    },
  ];

  return (
    <div className="custom-scrollbar flex-1 overflow-y-auto bg-[rgb(var(--wb-color-bg-base))] px-3 py-6 sm:px-5 md:px-8">
      <div className="mx-auto flex max-w-5xl flex-col gap-5">
        {/* Clean Attio workspace settings summary strip */}
        <section className="rounded-xl border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))] p-5 wb-shadow-e1">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[rgb(var(--wb-color-text-primary))]">
                Workspace &amp; builder preferences
              </h2>
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-[rgb(var(--wb-color-text-secondary))]">
                Configure local interface defaults and inspect the Argo execution context bound to this workspace.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <Chip>{props.namespaceScope}</Chip>
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-1.5 border-t border-[rgb(var(--wb-color-border-hairline))] pt-3">
            <Chip title={`Workspace: ${props.workspaceId}`}>{`Workspace: ${props.workspaceId}`}</Chip>
            <Chip title={`Project: ${props.projectId}`}>{`Project: ${props.projectId}`}</Chip>
            <Chip title={`Workflow: ${props.workflowName}`}>{`Workflow: ${props.workflowName}`}</Chip>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <section className={cardClassName}>
            <div className="flex flex-col gap-5">
              <div>
                <h2 className={cardTitleClassName}>Preferences</h2>
                <p className={cardSubtitleClassName}>
                  Preferences are stored in this browser and reused the next time the builder opens.
                </p>
              </div>

              <div>
                <p className={groupLabelClassName}>Appearance</p>
                <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                  <PreferenceOption
                    active={props.currentTheme === "light"}
                    icon={<SunMedium size={14} />}
                    label="Light"
                    description="Use a white canvas."
                    onClick={() => props.onThemeChange("light")}
                  />
                  <PreferenceOption
                    active={props.currentTheme === "dark"}
                    icon={<MoonStar size={14} />}
                    label="Dark"
                    description="Use a dark canvas."
                    onClick={() => props.onThemeChange("dark")}
                  />
                </div>
              </div>

              <hr className={dividerClassName} />

              <div>
                <p className={groupLabelClassName}>Default landing section</p>
                <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                  <PreferenceOption
                    active={props.preferredHomeSection === "pipelines"}
                    icon={<GitBranch size={14} />}
                    label="Pipelines"
                    description="Open the workflow editor."
                    onClick={() => props.onPreferredHomeSectionChange("pipelines")}
                  />
                  <PreferenceOption
                    active={props.preferredHomeSection === "workflows"}
                    icon={<Activity size={14} />}
                    label="Workflows"
                    description="View runs and templates."
                    onClick={() => props.onPreferredHomeSectionChange("workflows")}
                  />
                </div>
              </div>

              <hr className={dividerClassName} />

              <div>
                <p className={groupLabelClassName}>Default pipeline workspace</p>
                <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                  <PreferenceOption
                    active={!props.permissions.canViewLogs || props.preferredPipelineView === "pipeline"}
                    icon={<GitBranch size={14} />}
                    label="Editor"
                    description="Open the workflow graph."
                    onClick={() => props.onPreferredPipelineViewChange("pipeline")}
                  />
                  <PreferenceOption
                    active={props.permissions.canViewLogs && props.preferredPipelineView === "logs"}
                    icon={<Terminal size={14} />}
                    label="Executions"
                    description="View dry runs and submission messages."
                    disabled={!props.permissions.canViewLogs}
                    onClick={() => props.onPreferredPipelineViewChange("logs")}
                  />
                </div>
              </div>
            </div>
          </section>

          <div className="flex flex-col gap-5">
            <section className={cardClassName}>
              <div className="flex flex-col gap-3">
                <div>
                  <h2 className={cardTitleClassName}>Argo context</h2>
                  <p className={cardSubtitleClassName}>Runtime metadata available to this builder session.</p>
                </div>
                <div className="rounded-[10px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] px-3.5">
                  <ContextRow label="Namespace scope" value={props.namespaceScope} mono />
                  <ContextRow label="Workflow namespace" value={props.workflowNamespace} mono />
                  <ContextRow label="Workflow entrypoint" value={props.entrypoint} mono />
                  <ContextRow label="Workflow status" value={props.workflowStatus} />
                  <ContextRow label="Active session" value={props.activeSessionName ?? "Draft 1"} />
                  <ContextRow label="Open sessions" value={String(props.sessionCount)} />
                  {props.teamLabel ? <ContextRow label="Team label" value={props.teamLabel} /> : null}
                </div>
              </div>
            </section>

            <section className={cardClassName}>
              <div className="flex flex-col gap-3.5">
                <div>
                  <h2 className={cardTitleClassName}>Access</h2>
                  <p className={cardSubtitleClassName}>
                    Your permissions in this workspace.
                  </p>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2">
                  {capabilityItems.map((item) => (
                    <div
                      key={item.label}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium",
                        item.enabled
                          ? "border-[rgb(var(--wb-node-green-border))] bg-[rgb(var(--wb-node-green-bg))] text-[rgb(var(--wb-node-green-fg))]"
                          : "border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] text-[rgb(var(--wb-color-text-muted))]",
                      )}
                    >
                      {item.enabled ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                      <span>{item.label}<span className="sr-only">{item.enabled ? " enabled" : " disabled"}</span></span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {props.featureFlags.browserNotifications !== false ? (
              <section className={cardClassName}>
                <div className="flex flex-col gap-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className={cardTitleClassName}>Browser notifications</h2>
                      <p className={cardSubtitleClassName}>Get alerts when a run finishes while you view Runs.</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <PlatformStatusBadge
                        dot
                        tone={
                          props.notificationPermission === "granted"
                            ? "success"
                            : props.notificationPermission === "denied"
                              ? "danger"
                              : "warning"
                        }
                      >
                        Permission {props.notificationPermission}
                      </PlatformStatusBadge>
                      {props.notificationPreferences.muteAll ? (
                        <PlatformStatusBadge tone="warning">Muted</PlatformStatusBadge>
                      ) : null}
                    </div>
                  </div>

                  {props.notificationPermission === "denied" ? (
                    <p className={cardSubtitleClassName}>Allow notifications in your browser settings to receive alerts.</p>
                  ) : null}
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2">
                    {(
                      [
                        ["workflowSucceeded", "Workflow success"],
                        ["workflowFailed", "Workflow failure"],
                      ] as Array<[BrowserNotificationCategory, string]>
                    ).map(([category, label]) => {
                      const enabled = props.notificationPreferences.categories[category];
                      return (
                        <Button
                          key={category}
                          type="button"
                          aria-pressed={enabled}
                          variant={enabled ? "default" : "outline"}
                          onClick={() => toggleNotificationCategory(category)}
                          className="justify-start"
                        >
                          <Bell size={13} />
                          {label}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-[rgb(var(--wb-color-border-hairline))] pt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant={props.notificationPreferences.muteAll ? "default" : "outline"}
                      onClick={() =>
                        props.onNotificationPreferencesChange({
                          ...props.notificationPreferences,
                          muteAll: !props.notificationPreferences.muteAll,
                        })
                      }
                    >
                      {props.notificationPreferences.muteAll ? "Unmute all" : "Mute all"}
                    </Button>
                    {props.notificationPermission === "default" ? (
                      <Button type="button" size="sm" variant="outline" onClick={props.onRequestNotificationPermission}>
                        Request permission
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={props.notificationPermission !== "granted" || props.notificationPreferences.muteAll}
                      onClick={props.onSendTestNotification}
                    >
                      Send test notification
                    </Button>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
