import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkflowLogsView } from "./WorkflowLogsView";

describe("Execution output", () => {
  it("keeps keyboard focus on the output when a dry run replaces its button", () => {
    const onRunDryRun = vi.fn();
    const { rerender } = render(<WorkflowLogsView logs="" canViewLogs onRunDryRun={onRunDryRun} />);
    const start = screen.getByRole("button", { name: "Dry run" });
    start.focus();
    fireEvent.click(start);
    expect(onRunDryRun).toHaveBeenCalledOnce();
    rerender(<WorkflowLogsView logs="Starting" canViewLogs onRunDryRun={onRunDryRun} />);
    expect(screen.getByRole("log", { name: "Workflow output" })).toHaveFocus();
  });

  it("keeps restricted logs private and omits the dry run action when there are no steps", () => {
    const { rerender } = render(<WorkflowLogsView logs="Private" canViewLogs={false} onRunDryRun={vi.fn()} />);
    expect(screen.getByText("Execution logs are restricted")).toBeVisible();
    expect(screen.queryByText("Private")).toBeNull();
    rerender(<WorkflowLogsView logs="" canViewLogs={false} onRunDryRun={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Dry run" })).toBeNull();
    rerender(<WorkflowLogsView logs="" canViewLogs hasSteps={false} onRunDryRun={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Dry run" })).toBeNull();
  });

  it("preserves the reader's position during a run and follows a new run", () => {
    const { rerender } = render(<WorkflowLogsView logs="Start" compact canViewLogs />);
    const output = screen.getByRole("log");
    Object.defineProperties(output, {
      scrollHeight: { value: 440 },
      clientHeight: { value: 100 },
    });
    output.scrollTop = 60;
    fireEvent.scroll(output);
    rerender(<WorkflowLogsView logs="Start\nNext" compact canViewLogs />);
    expect(output.scrollTop).toBe(60);
    rerender(<WorkflowLogsView logs="New run" compact canViewLogs />);
    expect(output.scrollTop).toBe(440);
    expect(output).not.toHaveFocus();
  });
});
