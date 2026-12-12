import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformThemeProvider } from "@tiphys/ui-platform";
import type { FlowNodeData } from "@tiphys/workflow-domain";
import { draftMirrorStorage } from "../platform/storage";
import { sampleNodes, sampleSessions } from "../testing/fixtures";
import { geminiService } from "../services/geminiService";
import NodeConfigPanel from "./NodeConfigPanel";

afterEach(() => vi.restoreAllMocks());

function requestAiEdit() {
  fireEvent.click(screen.getByRole("button", { name: "Edit with AI" }));
  fireEvent.change(screen.getByPlaceholderText(/^e.g. Change image/), { target: { value: "Upgrade the image" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply AI instruction" }));
}

function pendingAiEdit() {
  let resolve!: (data: FlowNodeData) => void;
  vi.spyOn(geminiService, "editNode").mockImplementation(() => new Promise<FlowNodeData>(complete => { resolve = complete; }));
  return (data: FlowNodeData) => act(async () => resolve(data));
}

describe("node form synchronization", () => {
  it("moves keyboard focus and selection together across inspector tabs", () => {
    render(<PlatformThemeProvider><NodeConfigPanel selectedNode={sampleNodes[0]} onChange={vi.fn()} onDelete={vi.fn()} /></PlatformThemeProvider>);
    const properties = screen.getByRole("tab", { name: "Properties" });
    const logic = screen.getByRole("tab", { name: "Logic" });
    const advanced = screen.getByRole("tab", { name: "Advanced" });
    properties.focus();
    fireEvent.keyDown(properties, { key: "ArrowRight" });
    expect(logic).toHaveFocus();
    expect(logic).toHaveAttribute("aria-selected", "true");
    expect(properties).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel", { name: "Logic" })).toContainElement(screen.getByLabelText("Loop strategy"));
    fireEvent.keyDown(logic, { key: "End" });
    expect(advanced).toHaveFocus();
    fireEvent.keyDown(advanced, { key: "Home" });
    expect(properties).toHaveFocus();
    fireEvent.keyDown(properties, { key: "ArrowLeft" });
    expect(advanced).toHaveFocus();
  });

  it("distinguishes zero retries from clearing a numeric field", () => {
    const onChange = vi.fn();
    render(<PlatformThemeProvider><NodeConfigPanel selectedNode={sampleNodes[0]} onChange={onChange} onDelete={vi.fn()} /></PlatformThemeProvider>);
    fireEvent.click(screen.getByRole("tab", { name: "Advanced" }));
    const limit = screen.getByLabelText("Retry limit");
    fireEvent.change(limit, { target: { value: "0" } });
    expect(limit).toHaveValue(0);
    expect(onChange.mock.lastCall![1].retryStrategy.limit).toBe(0);
    fireEvent.change(limit, { target: { value: "" } });
    expect(onChange.mock.lastCall![1].retryStrategy.limit).toBeUndefined();
    const deadline = screen.getByLabelText("Active deadline in seconds");
    fireEvent.change(deadline, { target: { value: "10" } });
    fireEvent.change(deadline, { target: { value: "" } });
    expect(onChange.mock.lastCall![1].activeDeadlineSeconds).toBeUndefined();
    fireEvent.change(deadline, { target: { value: "-4" } });
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it("distinguishes the name, value and removal controls of each parameter", () => {
    render(<PlatformThemeProvider><NodeConfigPanel selectedNode={sampleNodes[0]} onChange={vi.fn()} onDelete={vi.fn()} /></PlatformThemeProvider>);
    fireEvent.click(screen.getByRole("tab", { name: "I/O" }));
    const add = screen.getByRole("button", { name: "Add input parameter" });
    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.change(screen.getByLabelText("Input parameter 2 name"), { target: { value: "path" } });
    fireEvent.change(screen.getByLabelText("Input parameter 2 value"), { target: { value: "/data" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove input parameter 1" }));
    expect(screen.getByLabelText("Input parameter 1 name")).toHaveValue("path");
    expect(screen.getByLabelText("Input parameter 1 value")).toHaveValue("/data");
  });

  it("keeps a local edit across unchanged parent data, then accepts a real external update with the same ID", () => {
    const node = structuredClone(sampleNodes[0]);
    const onChange = vi.fn();
    const panel = (selectedNode: typeof node) => <PlatformThemeProvider><NodeConfigPanel selectedNode={selectedNode} onChange={onChange} onDelete={() => {}} /></PlatformThemeProvider>;
    const { rerender } = render(panel(node));
    fireEvent.change(screen.getByDisplayValue("Extract Data"), { target: { value: "Pending local edit" } });

    // Selection/position updates may supply a fresh object before a local edit
    // is echoed. The unchanged source data must not reset the text being typed.
    rerender(panel({ ...structuredClone(node), position: { x: 300, y: 200 } }));
    expect(screen.getByDisplayValue("Pending local edit")).toBeTruthy();

    rerender(panel({ ...node, data: { ...node.data, label: "Restored by undo", container: { ...node.data.container!, image: "python:3.14" } } }));
    expect(screen.getByDisplayValue("Restored by undo")).toBeTruthy();
    expect(screen.getByDisplayValue("python:3.14")).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue("Restored by undo"), { target: { value: "Next edit" } });
    expect(onChange).toHaveBeenLastCalledWith(node.id, expect.objectContaining({ label: "Next edit", container: expect.objectContaining({ image: "python:3.14" }) }));
  });

  it("keeps earlier container resource edits intact for undo", () => {
    const node = { ...sampleNodes[0], data: {
      ...sampleNodes[0].data, type: "container-set" as const,
      containerSet: { containers: [{ name: "app", image: "alpine", command: "" }] },
    } };
    const onChange = vi.fn();
    render(<PlatformThemeProvider><NodeConfigPanel selectedNode={node} onChange={onChange} onDelete={() => {}} /></PlatformThemeProvider>);
    const cpu = screen.getByPlaceholderText("100m");
    fireEvent.change(cpu, { target: { value: "200m" } });
    fireEvent.change(cpu, { target: { value: "300m" } });
    expect(onChange.mock.calls[0][1].containerSet.containers[0].resources.requests.cpu).toBe("200m");
    expect(onChange.mock.calls[1][1].containerSet.containers[0].resources.requests.cpu).toBe("300m");
  });

  it("avoids duplicate container names and keeps a container selected after undo", () => {
    const node = { ...sampleNodes[0], data: {
      ...sampleNodes[0].data, type: "container-set" as const,
      containerSet: { containers: [{ name: "container-2", image: "alpine" }] },
    } };
    const onChange = vi.fn();
    const panel = (data: FlowNodeData) => <PlatformThemeProvider><NodeConfigPanel selectedNode={{ ...node, data }} onChange={onChange} onDelete={vi.fn()} /></PlatformThemeProvider>;
    const { rerender } = render(panel(node.data));
    fireEvent.click(screen.getByRole("button", { name: "Add container" }));
    rerender(panel(onChange.mock.lastCall![1]));
    expect(screen.getByLabelText("Container name")).toHaveValue("container-3");
    rerender(panel(node.data));
    expect(screen.getByLabelText("Container name")).toHaveValue("container-2");
    expect(screen.getByRole("button", { name: "Remove Container" })).toBeDisabled();
  });

  it("updates both subworkflow identifiers in one edit", () => {
    vi.spyOn(draftMirrorStorage, "load").mockReturnValue({ sessions: [{ ...sampleSessions[0], id: "one", name: "training" }], activeSessionId: null, savedAt: 1, baseSavedAt: 1 });
    const node = { ...sampleNodes[0], data: { ...sampleNodes[0].data, type: "sub-workflow" as const } };
    const onChange = vi.fn();
    render(<PlatformThemeProvider><NodeConfigPanel selectedNode={node} onChange={onChange} onDelete={() => {}} /></PlatformThemeProvider>);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "one" } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(node.id, expect.objectContaining({
      subWorkflow: { workflowId: "one", workflowName: "training" },
    }));
  });

  it("ignores an AI response after another node is selected", async () => {
    const complete = pendingAiEdit();
    const onChange = vi.fn();
    const panel = (selectedNode: typeof sampleNodes[number]) => <PlatformThemeProvider><NodeConfigPanel selectedNode={selectedNode} onChange={onChange} onDelete={() => {}} /></PlatformThemeProvider>;
    const { rerender } = render(panel(sampleNodes[0]));
    requestAiEdit();
    rerender(panel(sampleNodes[1]));
    await complete({ ...sampleNodes[0].data, label: "Stale AI response" });
    expect(screen.getByDisplayValue("Train Model")).toBeTruthy();
    expect(screen.queryByDisplayValue("Stale AI response")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not let an AI response overwrite newer manual edits", async () => {
    const complete = pendingAiEdit();
    const onChange = vi.fn();
    render(<PlatformThemeProvider><NodeConfigPanel selectedNode={sampleNodes[0]} onChange={onChange} onDelete={() => {}} /></PlatformThemeProvider>);
    requestAiEdit();
    fireEvent.change(screen.getByDisplayValue("Extract Data"), { target: { value: "New manual name" } });
    await complete({ ...sampleNodes[0].data, label: "Stale AI response" });
    expect(screen.getByDisplayValue("New manual name")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("node changed");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(sampleNodes[0].id, expect.objectContaining({ label: "New manual name" }));
  });

  it("shows the actual AI failure and allows retry", async () => {
    const editNode = vi.spyOn(geminiService, "editNode").mockRejectedValue(new Error("AI gateway timed out"));
    const onChange = vi.fn();
    render(<PlatformThemeProvider><NodeConfigPanel selectedNode={sampleNodes[0]} onChange={onChange} onDelete={() => {}} /></PlatformThemeProvider>);
    requestAiEdit();
    expect((await screen.findByRole("alert")).textContent).toBe("AI gateway timed out");
    expect((screen.getByRole("button", { name: "Apply AI instruction" }) as HTMLButtonElement).disabled).toBe(false);
    expect(onChange).not.toHaveBeenCalled();

    editNode.mockResolvedValue({ ...sampleNodes[0].data, label: "AI updated name" });
    fireEvent.click(screen.getByRole("button", { name: "Apply AI instruction" }));
    expect(await screen.findByDisplayValue("AI updated name")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onChange).toHaveBeenCalledExactlyOnceWith(sampleNodes[0].id, expect.objectContaining({ label: "AI updated name" }));
  });
});
