import type { ReactNode } from "react";
import { Clock3, ExternalLink, Terminal } from "lucide-react";
import { PlatformEmptyState, PlatformStatusBadge } from "@tiphys/ui-platform";
import { useWorkflowLogStream } from "../workflows/useWorkflowLogStream";

type RunDetailsPanelProps = {
  title: string;
  workflowName: string;
  namespace: string;
  status?: string;
  startedAt?: string | number;
  updatedAt?: string | number;
  outputUri?: string;
  subtitle?: string;
  initialLogs?: string;
  canViewLogs?: boolean;
  actions?: ReactNode;
};

const formatTimestamp = (value?: string | number) => {
  if (!value) {
    return "Unavailable";
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Unavailable" : parsed.toLocaleString();
};

const getStatusTone = (phase?: string): "default" | "success" | "warning" | "danger" | "info" => {
  if (phase === "Succeeded") {
    return "success";
  }
  if (phase === "Failed" || phase === "Error") {
    return "danger";
  }
  if (phase === "Running" || phase === "Submitted") {
    return "info";
  }
  if (phase === "Pending") {
    return "warning";
  }
  return "default";
};

function RecordField(props: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-[rgb(var(--wb-color-border-hairline))] py-2.5 last:border-b-0">
      <span className="shrink-0 text-[12px] font-medium text-[rgb(var(--wb-color-text-muted))]">
        {props.label}
      </span>
      <div className="min-w-0 text-right text-[12.5px] font-medium text-[rgb(var(--wb-color-text-primary))]">
        {props.children}
      </div>
    </div>
  );
}

export function RunDetailsPanel(props: RunDetailsPanelProps) {
  const { logs, mode } = useWorkflowLogStream({
    enabled: props.canViewLogs !== false,
    namespace: props.namespace,
    workflowName: props.workflowName,
    initialLogs: props.initialLogs,
  });

  return (
    <div className="flex h-full min-h-0 flex-col bg-[rgb(var(--wb-color-bg-surface))]">
      <div className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[rgb(var(--wb-color-text-primary))]">
              {props.workflowName}
            </h3>
            <p className="mt-0.5 text-[12px] text-[rgb(var(--wb-color-text-muted))]">
              {props.title} · <span className="font-mono">{props.subtitle || props.namespace}</span>
            </p>
          </div>
          <PlatformStatusBadge dot tone={getStatusTone(props.status)}>
            {props.status || "Unknown"}
          </PlatformStatusBadge>
        </div>
        {props.actions ? <div className="mt-3">{props.actions}</div> : null}
      </div>

      <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {/* Attio-style record attributes list */}
        <div className="rounded-xl border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] px-3.5 py-0.5">
          <RecordField label="Started">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Clock3 size={12} className="text-[rgb(var(--wb-color-text-muted))]" />
              {formatTimestamp(props.startedAt)}
            </span>
          </RecordField>
          <RecordField label="Updated">
            <span className="tabular-nums">{formatTimestamp(props.updatedAt)}</span>
          </RecordField>
          {props.outputUri ? (
            <RecordField label="Output URI">
              <span className="inline-flex items-center gap-1 break-all font-mono text-[11.5px] text-[rgb(var(--wb-color-accent-primary))]">
                <ExternalLink size={11} className="shrink-0" />
                {props.outputUri}
              </span>
            </RecordField>
          ) : null}
        </div>

        {/* High-contrast themed execution log viewer */}
        <div className="overflow-hidden rounded-xl border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-console))]">
          <div className="flex items-center justify-between border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-3.5 py-2">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[rgb(var(--wb-color-text-secondary))]">
              <Terminal size={13} className="text-[rgb(var(--wb-color-text-muted))]" />
              Logs
            </div>
            <PlatformStatusBadge dot tone={mode === "stream" ? "info" : "warning"}>
              {mode === "stream" ? "Incremental stream" : "Fallback polling"}
            </PlatformStatusBadge>
          </div>
          {props.canViewLogs === false ? (
            <div className="bg-[rgb(var(--wb-color-bg-surface))] p-4">
              <PlatformEmptyState
                icon={<Terminal size={18} />}
                title="Logs are restricted"
                body="The platform has disabled workflow log access for the current role."
              />
            </div>
          ) : (
            <pre className="custom-scrollbar max-h-[22rem] overflow-y-auto px-3.5 py-3 font-mono text-[11.5px] leading-relaxed text-[rgb(var(--wb-color-text-console))]">
              {logs || "Waiting for workflow logs…"}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
