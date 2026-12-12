import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformThemeProvider } from "@tiphys/ui-platform";
import type { Workflow, WorkflowListPage, WorkflowListQuery } from "@tiphys/workflow-domain";
import { getWorkflowRuntime, initializeWorkflowRuntime } from "../platform/runtime";
import { sampleWorkflowRuns } from "../testing/fixtures";
import { WorkflowsSection } from "./WorkflowsSection";

vi.mock("@monaco-editor/react", () => ({
  useMonaco: () => null,
  default: ({ value, onChange, options }: any) => (
    <textarea aria-label="YAML source" value={value} onChange={e => onChange(e.target.value)} readOnly={options.readOnly} />
  ),
}));

const runtime = getWorkflowRuntime();
const namespace = "workflows";
const template = {
  metadata: { name: "release", namespace, resourceVersion: "4" },
  spec: { entrypoint: "build", templates: [] },
};

afterEach(() => initializeWorkflowRuntime(runtime));

function setup(canWrite = true) {
  const workflows = {
    ...runtime.clients.workflows,
    listWorkflowPage: vi.fn(async (_query?: WorkflowListQuery): Promise<WorkflowListPage> => ({ items: sampleWorkflowRuns })),
    resumeWorkflow: vi.fn(async () => true),
    suspendWorkflow: vi.fn(async () => false),
  };
  const workflowTemplates = {
    ...runtime.clients.workflowTemplates,
    list: async () => [template],
    update: vi.fn(async () => template),
    run: vi.fn(async (): Promise<Workflow> => { throw new Error("Argo rejected the template."); }),
  };
  initializeWorkflowRuntime({
    ...runtime,
    shell: {
      ...runtime.shell,
      permissions: {
        ...runtime.shell.permissions, canSubmitWorkflow: canWrite, canEditWorkflow: canWrite,
        canManageWorkflowTemplates: canWrite, canViewLogs: false,
      },
    },
    clients: { ...runtime.clients, workflows, workflowTemplates },
  });
  render(<PlatformThemeProvider><WorkflowsSection namespace={namespace} /></PlatformThemeProvider>);
  return { workflows, workflowTemplates };
}

const button = (name: string) => screen.getByRole("button", { name });
const inspector = () => within(screen.getByTestId("workflow-inspector"));

describe("Workflow operations", () => {
  it("moves focus into inspectors and returns it to their controls", async () => {
    setup();
    const run = await screen.findByRole("button", { name: /Inspect workflow .*live/ });
    fireEvent.click(run);
    expect(button("Close inspector")).toHaveFocus();
    fireEvent.keyDown(button("Close inspector"), { key: "Escape" });
    expect(run).toHaveFocus();
    fireEvent.click(button("Templates"));
    const select = await screen.findByRole("button", { name: "Select template release" });
    fireEvent.click(select);
    expect(button("Close inspector")).toHaveFocus();
    fireEvent.click(button("Close inspector"));
    expect(select).toHaveFocus();
    const create = button("New template");
    fireEvent.click(create);
    fireEvent.click(button("Close inspector"));
    expect(create).toHaveFocus();
  });

  it("applies local search immediately, skips superseded queries and restores focus on clear", async () => {
    const { workflows } = setup();
    fireEvent.click(await screen.findByRole("button", { name: /Inspect workflow .*live/ }));
    const search = screen.getByRole("textbox", { name: "Search runs" });
    fireEvent.change(search, { target: { value: "owner" } });
    fireEvent.change(search, { target: { value: "OWNER=platform" } });
    expect(screen.queryByTestId("workflow-inspector")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Inspect workflow/ })).toHaveLength(1);
    expect(workflows.listWorkflowPage).toHaveBeenCalledOnce();
    await waitFor(() => expect(workflows.listWorkflowPage).toHaveBeenCalledTimes(2));
    fireEvent.click(button("Clear run search"));
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    fireEvent.click(button("Failed"));
    expect(screen.getAllByRole("button", { name: /Inspect workflow/ })).toHaveLength(1);
    fireEvent.click(button("Clear"));
    expect(button("Pending")).toHaveFocus();
    fireEvent.change(search, { target: { value: "train" } });
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(await screen.findAllByRole("button", { name: /Inspect workflow/ })).toHaveLength(3);
  });

  it("loads later pages once per click and keeps their runs visible after a refresh", async () => {
    const { workflows } = setup();
    const [first, second] = sampleWorkflowRuns;
    workflows.listWorkflowPage.mockImplementation(async query => query?.cursor
      ? { items: [first, second] } : { items: [first], nextCursor: "page-2" });
    fireEvent.click(button("Refresh runs"));
    const more = await screen.findByRole("button", { name: "Load more runs" });
    more.focus();
    fireEvent.click(more);
    const late = await screen.findByRole("button", { name: `Inspect workflow ${second.metadata.name}` });
    expect(late).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Load more runs" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Inspect workflow/ })).toHaveLength(2);
    fireEvent.click(late);
    workflows.listWorkflowPage.mockClear();
    fireEvent.click(button("Refresh runs"));
    await waitFor(() => expect(workflows.listWorkflowPage).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "page-2" })));
    expect(button("Close inspector")).toBeVisible();
    expect(late).toHaveAttribute("aria-pressed", "true");
  });

  it("allows the user to keep searching after ten pages and retry a failed page", async () => {
    const { workflows } = setup();
    await screen.findByRole("button", { name: /Inspect workflow .*live/ });
    const [first, , late] = sampleWorkflowRuns;
    workflows.listWorkflowPage.mockImplementation(async query => {
      const page = Number(query?.cursor || "1");
      return page <= 10 ? { items: [first], nextCursor: String(page + 1) } : { items: [late] };
    });
    fireEvent.change(screen.getByLabelText("Search runs"), { target: { value: "live" } });
    expect(await screen.findByText("No matches in the loaded runs")).toBeVisible();
    workflows.listWorkflowPage.mockRejectedValueOnce(new Error("Could not load page 11"));
    fireEvent.click(button("Load more runs"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load page 11");
    fireEvent.click(button("Load more runs"));
    expect(await screen.findByRole("button", { name: `Inspect workflow ${late.metadata.name}` })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(workflows.listWorkflowPage).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "11" }));
  });

  it("keeps template search separate and shows newly submitted runs outside earlier filters", async () => {
    const { workflowTemplates } = setup();
    await screen.findByRole("button", { name: /Inspect workflow .*live/ });
    const run = sampleWorkflowRuns[2];
    workflowTemplates.run.mockResolvedValue(run);
    fireEvent.click(button("Failed"));
    fireEvent.change(screen.getByLabelText("Search runs"), { target: { value: "train" } });
    fireEvent.click(button("Templates"));
    await screen.findByRole("button", { name: "Select template release" });
    const search = screen.getByRole("textbox", { name: "Search templates" });
    expect(search).toHaveValue("");
    fireEvent.change(search, { target: { value: "old" } });
    expect(screen.getByText("No templates match your search")).toBeVisible();
    fireEvent.click(button("Clear search"));
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: "BUILD" } });
    fireEvent.click(button("Run"));
    await screen.findByRole("button", { name: "Close inspector" });
    expect(inspector().getByText(run.metadata.name)).toBeVisible();
    expect(screen.getByLabelText("Search runs")).toHaveValue("");
    expect(button("Failed")).toHaveAttribute("aria-pressed", "false");
  });

  it("lets viewers inspect runs and template source without write controls", async () => {
    setup(false);
    fireEvent.click(await screen.findByRole("button", { name: /Inspect workflow .*live/ }));
    for (const label of ["Resubmit", "Suspend", "Delete"]) expect(button(label)).toBeDisabled();
    fireEvent.click(button("Templates"));
    fireEvent.click(await screen.findByRole("button", { name: "Select template release" }));
    expect(button("New template")).toBeDisabled();
    expect(inspector().getByLabelText("YAML source")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    for (const run of screen.getAllByRole("button", { name: "Run" })) expect(run).toBeDisabled();
  });

  it("only offers suspension for active runs and reports a failed suspension", async () => {
    const { workflows } = setup();
    fireEvent.click(await screen.findByRole("button", { name: /Inspect workflow .*sim-a1/ }));
    expect(screen.queryByRole("button", { name: /Suspend|Resume/ })).toBeNull();
    fireEvent.click(button("Close inspector"));
    const running = sampleWorkflowRuns[2];
    fireEvent.click(button(`Inspect workflow ${running.metadata.name}`));
    fireEvent.click(button("Suspend"));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not suspend");
    const suspended = { ...running, spec: { ...running.spec, suspend: true } };
    workflows.listWorkflowPage.mockResolvedValue({ items: [suspended] });
    fireEvent.click(button("Refresh runs"));
    fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
    expect(workflows.suspendWorkflow).toHaveBeenCalledOnce();
    expect(workflows.resumeWorkflow).toHaveBeenCalledOnce();
  });

  it("offers resume when a running workflow waits on a suspend step", async () => {
    const { workflows } = setup();
    const running = sampleWorkflowRuns[2];
    const status = { phase: "Running" as const, nodes: { approval: { type: "Suspend", phase: "Running" } } };
    workflows.listWorkflowPage.mockResolvedValue({ items: [{ ...running, status }] });
    fireEvent.click(button("Refresh runs"));
    fireEvent.click(await screen.findByRole("button", { name: /Inspect workflow .*live/ }));
    expect(button("Resume")).toBeEnabled();
  });

  it("opens the template inspector on request and reports run errors outside it", async () => {
    const { workflowTemplates } = setup();
    fireEvent.click(button("Templates"));
    await screen.findByRole("button", { name: "Select template release" });
    expect(screen.queryByTestId("workflow-inspector")).toBeNull();
    fireEvent.click(button("New template"));
    expect(inspector().getByRole("button", { name: "Run" })).toBeDisabled();
    fireEvent.click(button("Close inspector"));
    expect(screen.queryByTestId("workflow-inspector")).toBeNull();
    fireEvent.click(button("Run"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Argo rejected the template.");
    expect(workflowTemplates.run).toHaveBeenCalledWith(namespace, "release");
  });

  it("saves the edited template without nesting YAML or losing the revision", async () => {
    const { workflowTemplates } = setup();
    fireEvent.click(button("Templates"));
    fireEvent.click(await screen.findByRole("button", { name: "Select template release" }));
    const run = inspector().getByRole("button", { name: "Run" });
    expect(run).toBeEnabled();
    fireEvent.click(button("Edit"));
    expect(button("Save")).toBeDisabled();
    expect(run).toBeDisabled();
    fireEvent.change(screen.getByLabelText("YAML source"), {
      target: { value: "metadata: { name: release }\nspec: { entrypoint: verify, templates: [] }" },
    });
    fireEvent.click(button("Apply to form"));
    await screen.findByDisplayValue("verify");
    await waitFor(() => expect(button("Save")).toBeEnabled());
    expect(run).toBeDisabled();
    fireEvent.click(button("Save"));
    expect(workflowTemplates.update).toHaveBeenCalledWith(namespace, "release", {
      ...template, apiVersion: "argoproj.io/v1alpha1", kind: "WorkflowTemplate",
      spec: { entrypoint: "verify", templates: [] },
    });
  });
});
