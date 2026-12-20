import { useEffect, useMemo, useState } from "react";
import * as yaml from "js-yaml";
import type { AppEdge, AppNode, WorkflowMetadata, WorkflowSpec } from "@tiphys/workflow-domain";
import { generateYaml, parseYamlToWorkflow } from "@tiphys/workflow-domain";
import { YamlDocumentEditor } from "./YamlDocumentEditor";
import { yamlModelPaths } from "../yaml/monacoYaml";

interface YamlPreviewProps {
  nodes: AppNode[];
  edges: AppEdge[];
  metadata: WorkflowMetadata;
  spec: WorkflowSpec;
  onUpdate?: (parsed: {
    nodes: AppNode[];
    edges: AppEdge[];
    metadata: WorkflowMetadata;
    spec: WorkflowSpec;
  }) => void;
  onClose?: () => void;
  compact?: boolean;
  modelPath?: string;
  documentId?: string;
  /** Lets the user back out of an edit that blocks export. */
  onUndo?: () => void;
  canUndo?: boolean;
}

const YamlPreview: React.FC<YamlPreviewProps> = ({
  nodes,
  edges,
  metadata,
  spec,
  onUpdate,
  onClose,
  compact,
  modelPath = yamlModelPaths.pipelineInspector,
  documentId,
  onUndo,
  canUndo,
}) => {
  // Imported workflows block export for edits that only YAML can express. There is then no
  // valid manifest for the current graph, so nothing is offered for copy or download as if it were.
  const { yamlString, exportError } = useMemo(() => {
    try {
      return { yamlString: generateYaml(nodes, edges, metadata, spec), exportError: undefined };
    } catch (error) {
      return { yamlString: undefined, exportError: error instanceof Error ? error.message : String(error) };
    }
  }, [nodes, edges, metadata, spec]);
  const importedYaml = exportError && spec.editorSource
    ? spec.editorSource.text ?? yaml.dump(spec.editorSource.document, { indent: 2, lineWidth: -1, noRefs: true })
    : undefined;
  const [openedImport, setOpenedImport] = useState<{ documentId?: string; yaml: string } | null>(null);
  const showImported = openedImport && openedImport.documentId === documentId && openedImport.yaml === importedYaml;
  useEffect(() => { if (!showImported) setOpenedImport(null); }, [showImported]);

  const handleApply = async (nextValue: string) => {
    const parsed = parseYamlToWorkflow(nextValue);
    if (!parsed || !onUpdate) {
      throw new Error("Could not parse YAML or convert it back into the workflow graph.");
    }

    onUpdate(parsed);
  };

  if (exportError && !(showImported && importedYaml)) {
    return (
      <div className="custom-scrollbar flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto break-words p-4">
        <div
          role="alert"
          className="rounded-lg border border-[rgb(var(--wb-color-status-error)/0.3)] bg-[rgb(var(--wb-color-status-error)/0.08)] px-3 py-2.5 text-[13px] text-[rgb(var(--wb-color-status-error))]"
        >
          {exportError}
        </div>
        <div className="flex flex-wrap gap-2">
          {onUndo && canUndo ? (
            <button
              type="button"
              onClick={onUndo}
              className="h-8 rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-3 text-[12.5px] font-medium text-[rgb(var(--wb-color-text-primary))] wb-shadow-control transition-colors hover:border-[rgb(var(--wb-color-border-strong))]"
            >
              Undo last change
            </button>
          ) : null}
          {importedYaml ? (
            <button
              type="button"
              onClick={() => setOpenedImport({ documentId, yaml: importedYaml })}
              className="h-8 rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-3 text-[12.5px] font-medium text-[rgb(var(--wb-color-text-primary))] wb-shadow-control transition-colors hover:border-[rgb(var(--wb-color-border-strong))]"
            >
              Open imported YAML
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-3 text-[12.5px] font-medium text-[rgb(var(--wb-color-text-primary))] wb-shadow-control transition-colors hover:border-[rgb(var(--wb-color-border-strong))]"
            >
              Close
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <YamlDocumentEditor
      expandable
      title={exportError ? "Imported YAML" : "Workflow Manifest"}
      value={exportError ? importedYaml! : yamlString!}
      path={modelPath}
      documentId={documentId}
      compact={compact}
      schemaLabel="Official Argo schema"
      helpText="Workflow and WorkflowTemplate validation come from the official Argo JSON schema."
      applyLabel="Apply to pipeline"
      applySuccessMessage="YAML changes were applied to the pipeline graph."
      downloadFileName={`${metadata.name || "workflow"}${exportError ? "-imported" : ""}.yaml`}
      onApply={onUpdate ? handleApply : undefined}
      onClose={exportError ? () => setOpenedImport(null) : onClose}
      notice={
        exportError
          ? {
              tone: "warning",
              message: "This is the YAML as imported, without your visual edits. Applying it replaces the current graph.",
            }
          : undefined
      }
    />
  );
};

export default YamlPreview;
