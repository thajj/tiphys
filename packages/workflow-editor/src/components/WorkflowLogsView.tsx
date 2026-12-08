import { Activity, ArrowLeft, Terminal } from "lucide-react";
import { Button, PlatformEmptyState } from "@tiphys/ui-platform";

export function WorkflowLogsView(props: {
  logs: string;
  canViewLogs: boolean;
  compact?: boolean;
  hasSteps?: boolean;
  onRunDryRun?: () => void;
  onBackToEditor?: () => void;
}) {
  if (!props.canViewLogs) {
    return (
      <div className={props.compact ? "flex h-full items-center justify-center p-3" : "flex h-full items-center justify-center p-6"}>
        <div className="w-full max-w-md">
          <PlatformEmptyState
            icon={<Terminal size={20} />}
            title="Execution logs are restricted"
            body="The platform has disabled log visibility for the current role or environment."
          />
        </div>
      </div>
    );
  }

  if (!props.logs) {
    return (
      <div className={props.compact ? "flex h-full items-center justify-center p-3" : "flex h-full items-center justify-center p-6"}>
        <div className="w-full max-w-md">
          <PlatformEmptyState
            icon={<Terminal size={20} />}
            title="No execution logs yet"
            body={
              props.hasSteps === false
                ? "Add steps in the editor, then run a dry run or submit to Argo to stream output here."
                : "Run a dry run to simulate steps locally, or execute on Argo to stream output here."
            }
            action={
              props.onRunDryRun || props.onBackToEditor ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {props.onRunDryRun ? (
                    <Button type="button" size="sm" onClick={props.onRunDryRun}>
                      <Activity size={13} />
                      Run dry run
                    </Button>
                  ) : null}
                  {props.onBackToEditor ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={props.onRunDryRun ? "outline" : "default"}
                      onClick={props.onBackToEditor}
                    >
                      <ArrowLeft size={13} />
                      Back to editor
                    </Button>
                  ) : null}
                </div>
              ) : undefined
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[rgb(var(--wb-color-bg-console))]">
      <pre className="custom-scrollbar h-full overflow-y-auto px-5 py-4 font-mono text-[12px] leading-relaxed text-[rgb(var(--wb-color-text-console))]">
        {props.logs}
      </pre>
    </div>
  );
}
