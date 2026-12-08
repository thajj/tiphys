import { useEffect, useMemo, useRef, useState } from "react";
import Editor, { useMonaco } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { Check, Copy, Download, Edit2, Info, Save, WandSparkles, X } from "lucide-react";
import { Button, PlatformStatusBadge, usePlatformTheme } from "@tiphys/ui-platform";
import { ensureMonacoYaml } from "../yaml/monacoYaml";

type FeedbackTone = "success" | "warning" | "danger" | "info";

type FeedbackState = {
  tone: FeedbackTone;
  message: string;
};

type YamlDocumentEditorProps = {
  title: string;
  value: string;
  path: string;
  documentId?: string;
  readOnly?: boolean;
  compact?: boolean;
  schemaLabel?: string;
  helpText?: string;
  applyLabel?: string;
  applySuccessMessage?: string;
  downloadFileName?: string;
  onApply?: (value: string) => Promise<void> | void;
  onClose?: () => void;
  /** A persistent message about the document itself, shown above the editor. */
  notice?: FeedbackState;
};

type MonacoMarker = {
  message: string;
  severity: number;
  startLineNumber: number;
  startColumn: number;
};

const messageToneClasses: Record<FeedbackTone, string> = {
  success:
    "border-[rgb(var(--wb-node-green-border))] bg-[rgb(var(--wb-node-green-bg))] text-[rgb(var(--wb-node-green-fg))]",
  warning:
    "border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] text-[rgb(var(--wb-node-amber-fg))]",
  danger:
    "border-[rgb(var(--wb-color-status-error)/0.3)] bg-[rgb(var(--wb-color-status-error)/0.08)] text-[rgb(var(--wb-color-status-error))]",
  info:
    "border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-base))] text-[rgb(var(--wb-color-text-secondary))]",
};

export function YamlDocumentEditor(props: YamlDocumentEditorProps) {
  // A draft belongs to its source document. Changing documents must not carry
  // an unapplied edit into the next workflow or template's Apply callback.
  return <YamlDocumentEditorContent key={props.documentId ?? props.path} {...props} />;
}

function YamlDocumentEditorContent(props: YamlDocumentEditorProps) {
  const monaco = useMonaco();
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const { theme } = usePlatformTheme();
  const editorTheme = theme === "dark" ? "vs-dark" : "vs-light";
  const [draftValue, setDraftValue] = useState(props.value);
  const [isEditing, setIsEditing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [markers, setMarkers] = useState<MonacoMarker[]>([]);

  useEffect(() => {
    if (!isEditing) {
      setDraftValue(props.value);
    }
  }, [isEditing, props.value]);

  useEffect(() => {
    if (!monaco) {
      return;
    }

    const updateMarkers = () => {
      const model = monaco.editor.getModel(monaco.Uri.parse(props.path));
      if (!model) {
        setMarkers([]);
        return;
      }
      setMarkers(monaco.editor.getModelMarkers({ resource: model.uri }));
    };

    updateMarkers();
    const subscription = monaco.editor.onDidChangeMarkers((resources) => {
      if (resources.some((resource) => resource.toString() === props.path)) {
        updateMarkers();
      }
    });

    return () => {
      subscription.dispose();
    };
  }, [monaco, props.path]);

  const markerSummary = useMemo(() => {
    if (!monaco) {
      return { errors: 0, warnings: 0, infos: 0 };
    }

    return markers.reduce(
      (summary, marker) => {
        if (marker.severity === monaco.MarkerSeverity.Error) {
          summary.errors += 1;
        } else if (marker.severity === monaco.MarkerSeverity.Warning) {
          summary.warnings += 1;
        } else {
          summary.infos += 1;
        }
        return summary;
      },
      { errors: 0, warnings: 0, infos: 0 },
    );
  }, [markers, monaco]);

  const detailMarkers = useMemo(
    () =>
      [...markers]
        .sort((left, right) =>
          left.startLineNumber === right.startLineNumber
            ? left.startColumn - right.startColumn
            : left.startLineNumber - right.startLineNumber,
        )
        .slice(0, 5),
    [markers],
  );

  const canEdit = !props.readOnly && Boolean(props.onApply);
  const canApply =
    Boolean(props.onApply) &&
    draftValue !== props.value &&
    markerSummary.errors === 0 &&
    !isApplying;
  const currentValue = isEditing ? draftValue : props.value;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentValue);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      setFeedback({
        tone: "danger",
        message:
          error instanceof Error ? error.message : "Copy to clipboard is not available.",
      });
    }
  };

  const handleDownload = () => {
    const blob = new Blob([currentValue], { type: "text/yaml" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = props.downloadFileName || "manifest.yaml";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleApply = async () => {
    if (!props.onApply) {
      return;
    }

    setIsApplying(true);
    setFeedback(null);
    try {
      await props.onApply(draftValue);
      setFeedback({
        tone: "success",
        message: props.applySuccessMessage || "YAML changes applied successfully.",
      });
      setIsEditing(false);
    } catch (error) {
      setFeedback({
        tone: "danger",
        message:
          error instanceof Error ? error.message : "Failed to apply YAML changes.",
      });
    } finally {
      setIsApplying(false);
    }
  };

  const handleCancel = () => {
    setDraftValue(props.value);
    setFeedback(null);
    setIsEditing(false);
  };

  const handleFormat = async () => {
    await editorRef.current?.getAction("editor.action.formatDocument")?.run();
  };

  const validationTone: FeedbackTone =
    markerSummary.errors > 0
      ? "danger"
      : markerSummary.warnings > 0
        ? "warning"
        : "success";

  return (
    <div
      className={`flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[rgb(var(--wb-color-bg-surface))] ${
        props.compact ? "" : ""
      }`}
    >
      <div className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">
              {props.title}
            </h3>
            {isEditing ? (
              <PlatformStatusBadge dot tone="warning">
                Editing
              </PlatformStatusBadge>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span title={props.schemaLabel ? `Validated against ${props.schemaLabel}` : undefined}>
              <PlatformStatusBadge tone={validationTone}>
                {markerSummary.errors} errors
              </PlatformStatusBadge>
            </span>
            {markerSummary.warnings > 0 ? (
              <PlatformStatusBadge tone="warning">
                {markerSummary.warnings} warnings
              </PlatformStatusBadge>
            ) : null}
            {props.onClose ? (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={props.onClose}
                aria-label="Close YAML editor"
              >
                <X size={14} />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {isEditing ? (
              <>
                <Button
                  size="sm"
                  onClick={() => void handleApply()}
                  disabled={!canApply}
                >
                  <Save size={12} />
                  {isApplying ? "Applying…" : props.applyLabel || "Apply"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleFormat()}
                >
                  <WandSparkles size={12} />
                  Format
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleCancel}
                >
                  Cancel
                </Button>
              </>
            ) : canEdit ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setFeedback(null);
                  setIsEditing(true);
                }}
              >
                <Edit2 size={12} />
                Edit
              </Button>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleDownload}
            >
              <Download size={12} />
              Download
            </Button>
          </div>
        </div>

        {canEdit && isEditing ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[rgb(var(--wb-color-text-muted))]">
            <span className="inline-flex items-center gap-1">
              Autocomplete <kbd className="wb-kbd">Ctrl+Space</kbd>
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              Format <kbd className="wb-kbd">Shift+Alt+F</kbd>
            </span>
          </div>
        ) : null}
      </div>

      {props.notice ? (
        <div className="border-b border-[rgb(var(--wb-color-border-hairline))] px-3.5 py-2.5">
          <div
            role="alert"
            className={`rounded-lg border px-3 py-2 text-[12.5px] ${messageToneClasses[props.notice.tone]}`}
          >
            {props.notice.message}
          </div>
        </div>
      ) : null}

      {feedback ? (
        <div className="border-b border-[rgb(var(--wb-color-border-hairline))] px-3.5 py-2.5">
          <div
            className={`rounded-lg border px-3 py-2 text-[12.5px] ${messageToneClasses[feedback.tone]}`}
          >
            {feedback.message}
          </div>
        </div>
      ) : null}

      {detailMarkers.length > 0 ? (
        <div className="border-b border-[rgb(var(--wb-color-border-hairline))] px-3.5 py-2.5">
          <div
            className={`rounded-lg border px-3 py-2.5 text-[12.5px] ${
              markerSummary.errors > 0
                ? messageToneClasses.danger
                : messageToneClasses.warning
            }`}
          >
            <div className="flex items-center gap-1.5 font-medium">
              <Info size={13} />
              {markerSummary.errors > 0
                ? "Resolve YAML errors before applying changes."
                : "Review YAML warnings before applying changes."}
            </div>
            <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] leading-5">
              {detailMarkers.map((marker, index) => (
                <li key={`${marker.message}-${marker.startLineNumber}-${index}`}>
                  Line {marker.startLineNumber}, col {marker.startColumn}: {marker.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-hidden bg-[rgb(var(--wb-color-bg-surface))]">
        <Editor
          beforeMount={(instance) => {
            ensureMonacoYaml(instance);
          }}
          height="100%"
          language="yaml"
          path={props.path}
          theme={editorTheme}
          value={currentValue}
          onMount={(editor) => {
            editorRef.current = editor;
          }}
          onChange={(nextValue) => {
            if (isEditing) {
              setDraftValue(nextValue || "");
            }
          }}
          options={{
            automaticLayout: true,
            domReadOnly: !isEditing || props.readOnly,
            folding: true,
            fontSize: 12.5,
            formatOnPaste: isEditing,
            formatOnType: isEditing,
            glyphMargin: true,
            lineNumbersMinChars: 3,
            minimap: { enabled: false },
            padding: {
              top: 12,
              bottom: 12,
            },
            quickSuggestions: isEditing,
            readOnly: !isEditing || props.readOnly,
            renderValidationDecorations: "on",
            scrollBeyondLastLine: false,
            snippetSuggestions: "inline",
            suggestOnTriggerCharacters: isEditing,
            tabSize: 2,
            wordWrap: "on",
          }}
        />
      </div>
    </div>
  );
}
