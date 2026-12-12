import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PlatformThemeProvider } from "@tiphys/ui-platform";
import type { FlowNodeData } from "@tiphys/workflow-domain";
import * as runtime from "../platform/runtime";
import { sampleNodes } from "../testing/fixtures";
import NodeConfigPanel from "./NodeConfigPanel";

vi.mock("@monaco-editor/react", () => {
  const monaco = {
    MarkerSeverity: { Error: 8 },
    Uri: { parse: (path: string) => path },
    editor: {
      getModel: (path: string) => ({ getValue: () => document.querySelector<HTMLTextAreaElement>(`textarea[data-model="${path}"]`)?.value }),
      getModelMarkers: () => [],
      onDidChangeMarkers: () => ({ dispose() {} }),
    },
  };
  return {
    useMonaco: () => monaco,
    default: ({ value, path, options, onChange, onValidate }: any) => (
      <textarea data-model={path} aria-label={options.ariaLabel || "Inline code"} readOnly={options.readOnly}
        value={value} onChange={event => {
          onChange(event.target.value);
          onValidate?.(event.target.value === "kind: [" ? [
            { severity: 8, startLineNumber: 1, startColumn: 7, message: "Missing closing bracket" },
          ] : []);
        }} />
    ),
  };
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
});

afterEach(() => vi.restoreAllMocks());

function renderPanel(data: FlowNodeData) {
  const onChange = vi.fn();
  const node = { ...sampleNodes[0], data };
  render(<PlatformThemeProvider><NodeConfigPanel selectedNode={node} onChange={onChange} onDelete={vi.fn()} /></PlatformThemeProvider>);
  return onChange;
}

const base = sampleNodes[0].data;
const fields: [string, FlowNodeData, string, string][] = [
  ["Container command", base, "container.command", "python extract.py"],
  ["Source code", { ...base, type: "script", script: { image: "python", source: "print(1)" } }, "script.source", "print(1)"],
  ["Request body", { ...base, type: "http", http: { url: "https://example.org", method: "POST", body: "{}" } }, "http.body", "{}"],
  ["Loop items", { ...base, flowControl: { loop: { type: "withItems", value: "[1]" } } }, "flowControl.loop.value", "[1]"],
  ["Resource manifest", { ...base, type: "resource", resource: { action: "create", manifest: "kind: ConfigMap" } }, "resource.manifest", "kind: ConfigMap"],
];

describe("fullscreen node editor", () => {
  it.each(fields)("stages %s and returns focus on Escape and save", (title, data, path, original) => {
    const onChange = renderPanel(data);
    if (title === "Loop items") fireEvent.click(screen.getByRole("tab", { name: "Logic" }));
    const trigger = screen.getByRole("button", { name: "Expand " + title.toLowerCase() });
    fireEvent.click(trigger);
    const source = within(screen.getByRole("dialog", { name: title })).getByRole("textbox", { name: title });
    expect(source).toHaveValue(original);
    fireEvent.change(source, { target: { value: "discarded" } });
    // Monaco can consume a native keydown before React's bubble listener runs.
    source.addEventListener("keydown", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    fireEvent.keyDown(source, { key: "Escape", isComposing: true });
    expect(source).toHaveValue("discarded");
    fireEvent.keyDown(source, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    const modal = within(screen.getByRole("dialog", { name: title }));
    const text = modal.getByRole("textbox");
    expect(text).toHaveValue(original);
    fireEvent.change(text, { target: { value: "updated" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(modal.getByRole("button", { name: "Save and close" }));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0][1]).toHaveProperty(path, "updated");
    expect(trigger).toHaveFocus();
  });

  it("leaves an unapplied inline YAML draft intact after cancel", () => {
    const onChange = renderPanel(fields[4][1]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const inline = screen.getByLabelText("Resource Manifest");
    fireEvent.change(inline, { target: { value: "kind: Service" } });
    fireEvent.click(screen.getByRole("tab", { name: "Logic" }));
    expect(inline).not.toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Properties" }));
    expect(inline).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Expand resource manifest" }));
    const modal = within(screen.getByRole("dialog"));
    const text = modal.getByRole("textbox");
    expect(text).toHaveValue("kind: Service");
    expect(text.dataset.model).not.toBe(inline.dataset.model);
    fireEvent.change(text, { target: { value: "kind: Pod" } });
    fireEvent.click(modal.getByRole("button", { name: "Cancel" }));
    expect(inline).toHaveValue("kind: Service");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("blocks invalid YAML and replaces the inline draft only on a valid save", () => {
    const onChange = renderPanel(fields[4][1]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Resource Manifest"), { target: { value: "kind: Service" } });
    fireEvent.click(screen.getByRole("button", { name: "Expand resource manifest" }));
    const modal = within(screen.getByRole("dialog"));
    const save = modal.getByRole("button", { name: "Save and close" });
    fireEvent.change(modal.getByRole("textbox"), { target: { value: "kind: [" } });
    expect(save).toBeDisabled();
    expect(modal.getByRole("alert")).toHaveTextContent("Missing closing bracket");
    fireEvent.change(modal.getByRole("textbox"), { target: { value: "kind: Pod" } });
    fireEvent.click(save);
    expect(screen.getByLabelText("Resource Manifest")).toHaveValue("kind: Pod");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("checks YAML on keyboard save before Monaco reports a diagnostic", () => {
    const onChange = renderPanel(fields[4][1]);
    fireEvent.click(screen.getByRole("button", { name: "Expand resource manifest" }));
    const modal = within(screen.getByRole("dialog"));
    const text = modal.getByRole("textbox");
    fireEvent.change(text, { target: { value: "metadata: [" } });
    fireEvent.keyDown(text, { key: "s", ctrlKey: true });
    expect(modal.getByRole("alert")).toHaveTextContent(/unexpected end/i);
    expect(modal.getByRole("button", { name: "Save and close" })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(text, { target: { value: "kind: Pod" } });
    fireEvent.keyDown(text, { key: "s", metaKey: true });
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0][1].resource.manifest).toBe("kind: Pod");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the fullscreen editor read only for viewers", () => {
    const current = runtime.getWorkflowRuntime();
    vi.spyOn(runtime, "getWorkflowRuntime").mockReturnValue({
      ...current,
      shell: { ...current.shell, permissions: { ...current.shell.permissions, canEditWorkflow: false } },
    });
    const onChange = renderPanel(base);
    const trigger = screen.getByRole("button", { name: "Expand container command" });
    fireEvent.click(trigger);
    const modal = within(screen.getByRole("dialog"));
    expect(modal.getByRole("textbox")).toHaveAttribute("readonly");
    expect(modal.queryByRole("button", { name: "Save and close" })).toBeNull();
    fireEvent.keyDown(modal.getByRole("textbox"), { key: "s", ctrlKey: true });
    fireEvent.click(modal.getByRole("button", { name: "Close" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });
});
