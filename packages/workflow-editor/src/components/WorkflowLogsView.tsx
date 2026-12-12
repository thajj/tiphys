import { type RefObject, useLayoutEffect, useRef } from "react";
import { Activity, ArrowLeft, Terminal } from "lucide-react";
import { Button, PlatformEmptyState } from "@tiphys/ui-platform";

interface WorkflowLogsProps {
  logs: string;
  canViewLogs: boolean;
  compact?: boolean;
  hasSteps?: boolean;
  onRunDryRun?: () => void;
  onBackToEditor?: () => void;
  onViewRuns?: () => void;
}

function Output({ logs, focusOnOpen }: { logs: string; focusOnOpen?: RefObject<boolean> }) {
  const output = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  const previousLogs = useRef("");
  useLayoutEffect(() => {
    const element = output.current;
    if (!logs.startsWith(previousLogs.current)) following.current = true;
    previousLogs.current = logs;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [logs]);
  useLayoutEffect(() => {
    if (focusOnOpen?.current) {
      output.current?.focus({ preventScroll: true });
      focusOnOpen.current = false;
    }
  }, [focusOnOpen]);

  return (
    <pre
      ref={output}
      role="log"
      aria-label="Workflow output"
      tabIndex={0}
      className="custom-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap px-4 py-3 font-mono text-[12px] leading-relaxed text-[rgb(var(--wb-color-text-console))] [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[rgb(var(--wb-color-accent-primary))]"
      onScroll={({ currentTarget }) => {
        following.current = currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop < 8;
      }}
    >{logs}</pre>
  );
}

export function WorkflowLogsView({ logs, canViewLogs, compact, hasSteps, onRunDryRun, onBackToEditor, onViewRuns }: WorkflowLogsProps) {
  const focusOutput = useRef(false);
  if (compact) {
    return (
      <div className="flex h-full flex-col">
        {!canViewLogs || !logs ? (
          <p className="px-4 py-3 text-[12.5px] text-[rgb(var(--wb-color-text-muted))]">
            {canViewLogs ? "Start a dry run to see local output here." : "This account cannot view logs."}
          </p>
        ) : <Output logs={logs} />}
      </div>
    );
  }

  const actions = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {onBackToEditor && <Button type="button" size="sm" variant="outline" onClick={onBackToEditor}>
        <ArrowLeft size={13} /> Back to editor
      </Button>}
      {canViewLogs && hasSteps !== false && onRunDryRun && !logs && <Button type="button" size="sm"
        onBlur={() => { focusOutput.current = false; }}
        onClick={() => {
          focusOutput.current = true;
          onRunDryRun();
        }}>
        <Activity size={13} /> Dry run
      </Button>}
      {onViewRuns && <Button type="button" size="sm" variant="outline" onClick={onViewRuns}>View runs</Button>}
    </div>
  );

  if (!canViewLogs || !logs) {
    return (
      <div className="custom-scrollbar flex h-full min-h-0 overflow-auto p-3 sm:p-6">
        <div className="m-auto w-full max-w-md">
          <PlatformEmptyState
            icon={<Terminal size={20} />}
            title={canViewLogs ? "No execution logs yet" : "Execution logs are restricted"}
            body={!canViewLogs ? "This account cannot view logs."
              : hasSteps === false ? "Add steps to simulate a workflow. Open Workflows for Argo logs."
              : "A dry run simulates this draft locally. Open Workflows for Argo logs."}
            action={actions}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[rgb(var(--wb-color-bg-console))]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))] px-4 py-2">
        <h2 className="text-[13px] font-semibold">Workflow output</h2>
        {actions}
      </div>
      <Output logs={logs} focusOnOpen={focusOutput} />
    </div>
  );
}
