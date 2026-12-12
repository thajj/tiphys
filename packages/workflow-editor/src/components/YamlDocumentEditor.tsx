import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Editor, { useMonaco } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { loadAll } from "js-yaml";
import { Check, Copy, Download, Edit2, Info, Maximize2, Minimize2, Save, WandSparkles, X } from "lucide-react";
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
  expandable?: boolean;
  schemaLabel?: string;
  helpText?: string;
  applyLabel?: string;
  applySuccessMessage?: string;
  downloadFileName?: string;
  onApply?: (value: string) => Promise<void> | void;
  onEditingChange?: (editing: boolean) => void;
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

// Monaco reports diagnostics asynchronously. Check the current text again on save.
export function yamlSyntaxError(text: string): string | undefined {
  try {
    if (!loadAll(text).length) return "Enter a YAML document before saving.";
  } catch (error) {
    return error instanceof Error ? error.message.split("\n")[0] : "Check the YAML syntax.";
  }
}

export function YamlDocumentEditor(props: YamlDocumentEditorProps) {
  // A draft belongs to its source document. Changing documents must not carry
  // an unapplied edit into the next workflow or template's Apply callback.
  const key = props.documentId ?? props.path;
  return props.expandable
    ? <ExpandableDocument key={key} {...props} />
    : <YamlDocumentEditorContent key={key} {...props} />;
}

function ExpandableDocument(props: YamlDocumentEditorProps) {
  const [expanded, setExpanded] = useState(false);
  const dock = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // Keep the same Monaco instance, selection and undo history in both sizes.
  const [host] = useState(() => {
    const element = document.createElement("div");
    element.className = "h-full min-h-0 min-w-0";
    return element;
  });

  useLayoutEffect(() => {
    const modal = dialog.current!;
    const panel = dock.current!;
    if (!expanded) {
      const returning = host.parentElement === modal;
      panel.append(host);
      if (returning) toggle.current?.focus({ preventScroll: true });
      return;
    }
    modal.append(host);
    modal.showModal();
    toggle.current?.focus({ preventScroll: true });
    return () => modal.close();
  }, [expanded, host]);

  const label = expanded ? "Exit fullscreen" : "Expand YAML editor";
  const control = (
    <Button ref={toggle} size="icon-sm" variant="ghost" title={label} aria-label={label}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
    </Button>
  );

  return (
    <div className="contents"
      onKeyDownCapture={event => {
        if (expanded && event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          setExpanded(false);
        }
      }}
      onKeyDown={event => { if (expanded) event.stopPropagation(); }}
      onPaste={event => { if (expanded) event.stopPropagation(); }}
    >
      <div ref={dock} className="h-full min-h-0 min-w-0 flex-1" />
      <dialog
        ref={dialog}
        aria-label={props.title}
        className="nokey fixed inset-0 m-0 h-[100dvh] w-screen max-h-none max-w-none overflow-hidden border-0 p-0 text-inherit"
        onCancel={event => { event.preventDefault(); setExpanded(false); }}
      />
      {createPortal(<YamlDocumentEditorContent {...props} sizeControl={control} />, host)}
    </div>
  );
}

function YamlDocumentEditorContent(props: YamlDocumentEditorProps & { sizeControl?: ReactNode }) {
  const monaco = useMonaco();
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const originalValue = useRef(props.value);
  const { theme } = usePlatformTheme();
  const editorTheme = theme === "dark" ? "vs-dark" : "vs-light";
  const [draftValue, setDraftValue] = useState(props.value);
  const [isEditing, setIsEditing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [markers, setMarkers] = useState<MonacoMarker[]>([]);

  useEffect(() => {
    props.onEditingChange?.(isEditing);
  }, [isEditing, props.onEditingChange]);

  useLayoutEffect(() => {
    if (isEditing) editorRef.current?.focus();
    else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = isEditing;
  }, [isEditing]);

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
    isEditing && canEdit &&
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
    if (!canApply || !props.onApply) {
      return;
    }

    const syntaxError = yamlSyntaxError(draftValue);
    if (syntaxError) {
      setFeedback({ tone: "danger", message: syntaxError });
      editorRef.current?.focus();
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
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[rgb(var(--wb-color-bg-surface))]"
      onKeyDownCapture={event => {
        if (!isEditing || event.nativeEvent.isComposing || !(event.metaKey || event.ctrlKey) ||
            event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return;
        event.preventDefault();
        event.stopPropagation();
        void handleApply();
      }}
    >
      <div className="custom-scrollbar max-h-[45%] shrink-0 overflow-y-auto border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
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

          <div className="flex flex-wrap items-center gap-1.5">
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
            {props.sizeControl}
            {props.onClose ? (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={props.onClose}
                disabled={isApplying}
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
                  aria-keyshortcuts="Control+S Meta+S"
                >
                  <Save size={12} />
                  {isApplying ? "Applying…" : props.applyLabel || "Apply"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canEdit || isApplying}
                  onClick={() => void handleFormat()}
                >
                  <WandSparkles size={12} />
                  Format
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleCancel}
                  disabled={isApplying}
                >
                  Cancel
                </Button>
              </>
            ) : canEdit ? (
              <Button
                ref={editButton}
                size="sm"
                variant="outline"
                onClick={() => {
                  originalValue.current = props.value;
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

        {canEdit && isEditing && !props.compact ? (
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
        {isEditing && !isApplying && originalValue.current !== props.value && draftValue !== props.value && (
          <p role="alert" className="mt-2 text-xs text-[rgb(var(--wb-color-text-secondary))]">
            This document changed during editing. Applying your draft will replace the newer version.
          </p>
        )}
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
            role={feedback.tone === "danger" ? "alert" : "status"}
            className={`break-words rounded-lg border px-3 py-2 text-[12.5px] ${messageToneClasses[feedback.tone]}`}
          >
            {feedback.message}
          </div>
        </div>
      ) : null}

      {detailMarkers.length > 0 ? (
        <div className="custom-scrollbar max-h-[25%] overflow-y-auto break-words border-b border-[rgb(var(--wb-color-border-hairline))] px-3.5 py-2.5">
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
                  <button type="button" className="w-full text-left hover:underline"
                    onClick={() => {
                      const editor = editorRef.current;
                      editor?.setPosition({ lineNumber: marker.startLineNumber, column: marker.startColumn });
                      editor?.revealLineInCenter(marker.startLineNumber);
                      editor?.focus();
                    }}>
                    Line {marker.startLineNumber}, column {marker.startColumn}. {marker.message}
                  </button>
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
            if (isEditing) editor.focus();
          }}
          onChange={(nextValue) => {
            if (isEditing && canEdit && !isApplying) {
              setFeedback(null);
              setDraftValue(nextValue || "");
            }
          }}
          options={{
            ariaLabel: props.title,
            automaticLayout: true,
            domReadOnly: !isEditing || !canEdit || isApplying,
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
            readOnly: !isEditing || !canEdit || isApplying,
            renderValidationDecorations: "on",
            scrollBeyondLastLine: false,
            snippetSuggestions: "inline",
            suggestOnTriggerCharacters: isEditing,
            tabSize: 2,
            tabFocusMode: true,
            wordWrap: "on",
          }}
        />
      </div>
    </div>
  );
}
