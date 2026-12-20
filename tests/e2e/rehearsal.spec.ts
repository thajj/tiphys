import { expect, test, type Page } from "@playwright/test";
import { importSample, openEditor } from "./helpers";

function step(page: Page, name: string) {
  return page
    .getByRole("region", { name: "Run timeline" })
    .getByRole("button", { name: `Inspect ${name}`, exact: true });
}

test("rehearses a failed branch and compares parallel and serial runs locally", async ({ page }, testInfo) => {
  const submissions: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/platform/workflows/")) {
      submissions.push(request.url());
    }
  });
  await openEditor(page, testInfo);
  await page.getByRole("button", { name: /Try starter pipeline/i }).click();
  await page.getByRole("tab", { name: "Rehearse" }).click();
  const duration = page.getByLabel("Scenario duration");
  await expect(duration).toHaveText("24s");
  await step(page, "validate").click();
  await page.getByRole("button", { name: "Fail step" }).click();
  await expect(step(page, "validate")).toHaveAttribute("data-state", "failed");
  await expect(step(page, "transform")).toHaveAttribute("data-state", "succeeded");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "blocked");

  await page.getByRole("button", { name: "Reset scenario" }).click();
  await expect(step(page, "publish")).toHaveAttribute("data-state", "succeeded");
  const parallelism = page.getByRole("spinbutton", { name: "Parallel steps" });
  await parallelism.fill("1");
  await parallelism.blur();
  await expect(duration).toHaveText("32s");
  const position = page.getByRole("slider", { name: "Playback position" });
  await position.press("Home");
  await expect(step(page, "collect")).toHaveAttribute("data-state", "running");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "pending");
  await position.press("End");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "succeeded");
  expect(submissions).toEqual([]);
});

test("compares fail fast with a queued branch using the keyboard", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openEditor(page, testInfo);
  const launcher = page.getByTestId("empty-canvas-launcher");
  await launcher.getByRole("button", { name: "Fail validate" }).click();
  await launcher.getByRole("button", { name: "View timeline" }).click();
  const limit = page.getByRole("spinbutton", { name: "Parallel steps" });
  await limit.fill("1");
  await limit.press("Tab");
  const policy = page.getByRole("checkbox", { name: "Fail fast" });
  await expect(policy).toBeFocused();
  await expect(policy).toBeChecked();
  await expect(page.getByLabel("Scenario duration")).toHaveText("16s");
  await step(page, "transform").click();
  await expect(page.getByRole("region", { name: "Selected step" })).toContainText(
    "Fail fast stopped new tasks when validate failed",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await policy.scrollIntoViewIfNeeded();
  await expect(policy).toBeInViewport();
  await policy.press("Space");
  await expect(policy).toBeFocused();
  await expect(page.getByLabel("Scenario duration")).toHaveText("24s");
  await expect(step(page, "transform")).toHaveAttribute("data-state", "succeeded");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "blocked");
});

test("keeps a simulated failure out of the imported workflow", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page, "rehearsal-import");
  const rehearse = page.getByRole("tab", { name: "Rehearse" });
  await rehearse.click();
  await step(page, "collect").click();
  await page.getByRole("button", { name: "Fail step" }).click();
  await expect(step(page, "collect")).toHaveAttribute("data-state", "failed");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "blocked");
  await page.getByRole("tab", { name: "Editor" }).click();
  const nodes = page.locator(".react-flow__node");
  await expect(nodes).toHaveCount(4);
  await expect(nodes.filter({ hasText: "Failed" })).toHaveCount(0);
  await rehearse.click();
  await expect(step(page, "publish")).toHaveAttribute("data-state", "succeeded");
});

test("previews a failure without loading steps into the empty draft", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  const launcher = page.getByTestId("empty-canvas-launcher");
  await launcher.getByRole("button", { name: "Fail validate" }).click();
  await expect(launcher).toContainText("1 blocked");
  await launcher.getByRole("button", { name: "View timeline" }).click();
  await expect(step(page, "publish")).toHaveAttribute("data-state", "blocked");
  await page.getByRole("button", { name: "Back to editor" }).click();
  await expect(launcher).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();
});

test("protects selected editor steps and unapplied YAML across workspace views", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page, "rehearsal-draft");
  const nodes = page.locator(".react-flow__node");
  await nodes.filter({ hasText: "validate" }).click();
  await expect(nodes.filter({ hasText: "validate" })).toHaveClass(/selected/);
  await page.getByRole("button", { name: "YAML", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator(".monaco-editor textarea.inputarea").focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\n# keep-my-unapplied-edit\n");
  await page.getByRole("tab", { name: "Rehearse" }).click();
  await step(page, "transform").click();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("button", { name: "Open step in editor" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Editor" }).click();
  await expect(nodes).toHaveCount(4);
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("keep-my-unapplied-edit");
  await page.getByRole("tab", { name: "Executions" }).click();
  await expect(page.getByRole("heading", { name: "No execution logs yet" })).toBeVisible();
  await page.keyboard.press("Delete");
  await page.getByRole("tab", { name: "Editor" }).click();
  await expect(nodes).toHaveCount(4);
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("keep-my-unapplied-edit");
});

test("compares the finish time at a parallel join and steps through the schedule", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await page.getByRole("tab", { name: "Rehearse" }).click();
  const duration = page.getByLabel("Scenario duration");
  await step(page, "validate").click();
  await page.getByRole("button", { name: "Try 4s Same finish time" }).click();
  await expect(duration).toHaveText("24s");
  await step(page, "transform").click();
  await page.getByRole("button", { name: "Try 4s 4s faster overall" }).click();
  await expect(duration).toHaveText("20s");
  await page.getByRole("button", { name: "Previous event" }).click();
  await expect(step(page, "publish")).toHaveAttribute("data-state", "running");
  await page.getByRole("button", { name: "Previous event" }).click();
  await expect(step(page, "transform")).toHaveAttribute("data-state", "running");
  await page.getByRole("button", { name: "Try one at a time 4s slower overall" }).click();
  await expect(duration).toHaveText("24s");
  await page.getByRole("spinbutton", { name: "Duration in seconds" }).fill("160");
  await expect(page.getByText("60s over the 120s deadline")).toBeVisible();
});

test("plays and pauses the schedule and highlights a critical path", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await page.getByRole("tab", { name: "Rehearse" }).click();
  await page.getByRole("button", { name: "Play rehearsal" }).click();
  await expect(step(page, "collect")).toHaveAttribute("data-state", "running");
  await page.getByRole("button", { name: "Pause rehearsal" }).click();
  await page.getByRole("button", { name: "Next event" }).click();
  await expect(step(page, "validate")).toHaveAttribute("data-state", "running");
  await expect(step(page, "transform")).toHaveAttribute("data-state", "running");
  await page.getByRole("button", { name: "Critical path" }).click();
  await expect(step(page, "transform")).toHaveAttribute("data-dim", "true");
  await expect(step(page, "validate")).toHaveAttribute("data-dim", "false");
  await page.setViewportSize({ width: 390, height: 844 });
  await step(page, "collect").press("ArrowDown");
  await expect(step(page, "validate")).toBeFocused();
  await step(page, "validate").press("End");
  await expect(step(page, "publish")).toBeFocused();
  await expect(step(page, "publish")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("phone-rehearsal.png") });
});

test("rehearses a draft after deleting a step and after undo", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page, "rehearsal-delete");
  const rehearse = page.getByRole("tab", { name: "Rehearse" });
  await rehearse.click();
  await step(page, "validate").click();
  await page.getByRole("button", { name: "Open step in editor" }).click();
  await page.getByRole("button", { name: "Delete step", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete step" }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await rehearse.click();
  await expect(step(page, "publish")).toHaveAttribute("data-state", "succeeded");
  await expect(step(page, "validate")).toHaveCount(0);
  await page.getByRole("tab", { name: "Editor" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await rehearse.click();
  await expect(step(page, "validate")).toHaveAttribute("data-state", "succeeded");
});

test("lets viewers rehearse without changing the saved workflow", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  const saved = page.waitForResponse(async (response) => {
    if (!response.url().includes("/session/drafts/") || response.request().method() !== "PUT" || !response.ok())
      return false;
    const draft = await response.json();
    return draft.sessions.some((session: { nodes: unknown[] }) => session.nodes.length === 4);
  });
  await importSample(page, "viewer-rehearsal");
  await saved;
  await page.setExtraHTTPHeaders({
    "X-Auth-Proxy-Secret": "e2e-proxy-proof-at-least-32-characters",
    "X-Auth-Request-User": `${testInfo.testId}:${testInfo.retry}`,
    "X-Auth-Request-Groups": "viewers",
  });
  const writes: string[] = [];
  page.on("request", (request) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) writes.push(request.url());
  });
  await page.reload();
  await expect(page.getByText("Read-only mode", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Rehearse" }).click();
  await step(page, "validate").click();
  await page.getByRole("button", { name: "Fail step" }).click();
  await expect(step(page, "publish")).toHaveAttribute("data-state", "blocked");
  await expect(page.getByRole("button", { name: "Open step in editor" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Editor" }).click();
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();
  expect(writes).toEqual([]);
});

test("plays and scrubs the starter without adding nodes or submitting a run", async ({ page }, testInfo) => {
  const submissions: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().includes("/workflows/")) submissions.push(request.url());
  });
  await openEditor(page, testInfo);
  const preview = page.getByTestId("empty-canvas-launcher");
  const slider = preview.getByRole("slider", { name: "Preview time" });
  const collect = preview.getByRole("button", { name: "Fail collect" });
  const publish = preview.getByRole("button", { name: "Fail publish" });
  await expect(slider).toHaveValue("24");
  await preview.getByRole("button", { name: "Play preview" }).click();
  await expect(collect).toHaveAttribute("data-state", "running");
  await expect(publish).toHaveAttribute("data-state", "pending");
  await expect(slider).not.toHaveValue("0");
  await preview.getByRole("button", { name: "Pause preview" }).click();
  await slider.press("End");
  await expect(publish).toHaveAttribute("data-state", "succeeded");
  await slider.press("Home");
  await expect(collect).toHaveAttribute("data-state", "running");
  await collect.click();
  await expect(publish).toHaveAttribute("data-state", "blocked");
  await preview.getByRole("button", { name: "Reset preview" }).click();
  await expect(publish).toHaveAttribute("data-state", "succeeded");
  await expect(slider).toHaveValue("24");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  expect(submissions).toEqual([]);
});

test("keeps the starter static with reduced motion and mounts one canvas when a draft opens", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openEditor(page, testInfo);
  const launcher = page.getByTestId("empty-canvas-launcher");
  const preview = launcher.getByRole("group", { name: "Starter pipeline" });
  await expect(preview).toBeVisible();
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.locator(".react-flow")).toHaveCount(0);
  const frame = preview.locator(".rh-preview");
  await expect(frame).toHaveAttribute("data-moment-still", "reduced");
  const position = await frame.evaluate(el => el.style.getPropertyValue("--mo-x"));
  await frame.hover({ position: { x: 20, y: 30 } });
  await expect(frame).toHaveCSS("--mo-x", position);
  await launcher.getByRole("button", { name: "Try starter pipeline" }).click();
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.locator(".react-flow")).toHaveCount(1);
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
});
