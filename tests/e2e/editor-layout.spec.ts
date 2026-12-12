import { expect, test, type Page } from "@playwright/test";
import { expectStepsInView, importSample, openEditor } from "./helpers";

test("keeps steps visible beside the inspector and above live output", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 954, height: 942 });
  await openEditor(page, testInfo);
  await importSample(page);
  await page.getByRole("button", { name: "Toggle inspector", exact: true }).click();
  const inspector = page.getByTestId("workflow-inspector-drawer");
  await inspector.getByRole("button", { name: "publish", exact: true }).click();
  await expect(inspector.locator('input[value="python:3.13-alpine"]')).toBeVisible();
  await page.getByRole("button", { name: "Dry run", exact: true }).click();
  const output = page.getByRole("log", { name: "Workflow output" });
  await expect(output).toContainText("Workflow simulation completed", { timeout: 12000 });
  await expect.poll(() => output.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2);
  await expectStepsInView(page);
  await page.getByRole("separator", { name: "Resize output panel" }).press("ArrowUp");
  await expect(page.getByTestId("workflow-bottom-drawer")).toHaveCSS("height", "240px");
  await expectStepsInView(page);
  await page.screenshot({ path: testInfo.outputPath("inspector-and-logs.png") });
  await page.getByRole("button", { name: "Toggle layout direction" }).click();
  await expectStepsInView(page);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expectStepsInView(page);
});

test("allows a narrow screen to inspect a step and return to the entire workflow", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page, testInfo);
  await expect(page.getByTestId("empty-canvas-launcher")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("narrow-start.png") });
  await importSample(page);
  await expectStepsInView(page);
  await page.screenshot({ path: testInfo.outputPath("narrow-editor.png") });
  await page.locator(".react-flow__node").filter({ hasText: "publish" }).click();
  await page.getByRole("button", { name: "Close inspector", exact: true }).click();
  await expectStepsInView(page);
  await page.getByRole("button", { name: "Toggle bottom panel" }).click();
  await page.mouse.move(20, 200);
  await expectStepsInView(page);
  await page.screenshot({ path: testInfo.outputPath("narrow-output.png") });
  const header = await page.getByRole("navigation", { name: "Workflow workspace" }).boundingBox();
  const rail = await page.getByTestId("platform-preview-rail").boundingBox();
  expect(header!.x).toBe(rail!.x + rail!.width);
  expect(header!.x + header!.width).toBe(390);
});

test("gives repeated steps distinct names and ignores manifest pastes inside inputs", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const add = page.getByRole("button", { name: "Add Container step", exact: true });
  await add.click();
  if (!await add.isVisible()) await page.getByRole("button", { name: "Library", exact: true }).click();
  await add.click();
  const step = page.getByTestId("workflow-inspector-drawer").locator('input[value="Container 2"]');
  await expect(step).toBeVisible();
  await step.evaluate(input => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", "kind: Workflow\nspec:\n  workflowTemplateRef:\n    name: other");
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
});

test("restores a deleted step and its connections with the keyboard", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page);
  const step = page.locator(".react-flow__node").filter({ hasText: "transform" });
  await step.click();
  await page.keyboard.press("Delete");
  await expect(step).toHaveCount(0);
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(step).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(step).toHaveCount(0);
});

test("recovers the latest edit on reload before the server save", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  const firstSave = page.waitForResponse(async response => {
    if (!response.url().includes("/session/drafts/") || response.request().method() !== "PUT") return false;
    return (await response.json()).sessions[0].nodes.length === 4;
  });
  await importSample(page);
  await firstSave;
  await page.locator(".react-flow__node").filter({ hasText: "collect" }).click();
  const image = page.getByTestId("workflow-inspector-drawer").locator('input[value="python:3.13-alpine"]');
  // Stop the save debounce, then reload against the last acknowledged version.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await image.fill("python:3.14-alpine");
  await expect(page.locator(".react-flow__node").filter({ hasText: "python:3.14-alpine" })).toHaveCount(1);
  await page.reload();
  await page.clock.resume();
  await expect(page.locator(".react-flow__node").filter({ hasText: "python:3.14-alpine" })).toHaveCount(1);
});

async function expectPanelControls(page: Page) {
  const header = page.getByRole("navigation", { name: "Workflow workspace" });
  const library = header.getByRole("button", { name: "Library", exact: true });
  const inspector = header.getByRole("button", { name: "Toggle inspector" });
  await expect(library).toBeInViewport({ ratio: 1 });
  await expect(inspector).toBeInViewport({ ratio: 1 });
  const [bar, left, right] = await Promise.all([header.boundingBox(), library.boundingBox(), inspector.boundingBox()]);
  expect(left!.x - bar!.x).toBeLessThanOrEqual(16);
  expect(bar!.x + bar!.width - right!.x - right!.width).toBeLessThanOrEqual(16);
  expect(left!.y).toBe(right!.y);
  return { library, inspector };
}

test("docks both panels and output around the ETL workflow", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 954, height: 942 });
  await openEditor(page, testInfo);
  await importSample(page);
  await page.getByRole("button", { name: "Dark mode" }).click();
  const { library, inspector } = await expectPanelControls(page);
  await library.click();
  await page.getByRole("button", { name: /Add ETL .* pattern/ }).click();
  await page.getByRole("button", { name: /^Open in New Tab/ }).click();
  await expectStepsInView(page, 3);
  await page.locator(".react-flow__node").filter({ hasText: "Extract GCS" }).click();
  const bottom = page.getByRole("button", { name: "Toggle bottom panel" });
  await bottom.click();
  for (const button of [library, bottom, inspector]) await expect(button).toHaveAttribute("aria-expanded", "true");
  const sidebar = page.getByRole("complementary", { name: "Step library" });
  const output = page.getByTestId("workflow-bottom-drawer");
  const settings = page.getByTestId("workflow-inspector-drawer");
  await expectStepsInView(page, 3);
  const [left, middle, right] = await Promise.all([sidebar.boundingBox(), output.boundingBox(), settings.boundingBox()]);
  expect(middle!.x).toBe(left!.x + left!.width);
  expect(middle!.x + middle!.width).toBe(right!.x);
  await page.mouse.move(460, 66);
  await expect(page.getByRole("tooltip").filter({ hasText: "Hide logs and validation" })).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("workspace-panels.png") });
  await page.getByRole("button", { name: "Expand container command" }).click();
  const dialog = page.getByTestId("node-fullscreen-editor");
  await expect(dialog.locator(".view-lines")).toContainText("gsutil");
  await expect(dialog).toHaveCSS("width", "954px");
  await expect(dialog).toHaveCSS("height", "942px");
  await page.screenshot({ path: testInfo.outputPath("workspace-command.png") });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expectStepsInView(page, 3);
  for (const button of [library, bottom, inspector]) await expect(button).toHaveAttribute("aria-expanded", "true");
});

test("keeps panel and canvas actions reachable as the editor resizes", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const { library, inspector } = await expectPanelControls(page);
    await library.click();
    await expect(page.getByRole("button", { name: "Add Script step" })).toBeInViewport();
    await inspector.click();
    await expect(inspector).toHaveAttribute("aria-expanded", "true");
    await expect(library).toHaveAttribute("aria-expanded", String(width >= 1024));
    await page.getByRole("button", { name: "Close inspector", exact: true }).click();
    if (width >= 1024) await library.click();
    await expectStepsInView(page);
    for (const name of ["Auto-arrange layout", "fit view", "Trace dependencies", "Run", "Dry run"]) {
      await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    await page.mouse.move(20, 200);
    await page.screenshot({ path: testInfo.outputPath(`layout-${width}.png`) });
  }
});

test("drags steps out of the docked Library and connects them on the canvas", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 954, height: 942 });
  await openEditor(page, testInfo);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  const steps = page.locator(".react-flow__node");
  await page.getByRole("button", { name: "Add Container step" }).dragTo(canvas, { targetPosition: { x: 88, y: 180 } });
  await expectStepsInView(page, 1);
  const script = page.getByRole("button", { name: "Add Script step" });
  await script.dragTo(canvas, { targetPosition: { x: 56, y: 560 } });
  await expectStepsInView(page, 2);
  const start = steps.filter({ hasText: "Container" }).locator(".react-flow__handle.source");
  const end = steps.filter({ hasText: "Script" }).locator(".react-flow__handle.target");
  await start.dragTo(end, { steps: 15 });
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await page.getByRole("button", { name: "Auto-arrange layout" }).click();
  await expectStepsInView(page, 2);
  await page.getByRole("button", { name: "Trace dependencies" }).click();
  await expect(page.getByRole("button", { name: "Trace dependencies" })).toHaveAttribute("aria-pressed", "false");
});

test("offers workflow actions on a phone without displacing either panel toggle", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openEditor(page, testInfo);
  await expectPanelControls(page);
  await expect(page.getByTestId("empty-canvas-launcher")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try starter pipeline" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("slider", { name: "Preview time" })).toBeInViewport({ ratio: 1 });
  const launcher = page.getByTestId("empty-canvas-launcher");
  await expect.poll(() => launcher.evaluate(element => {
    const outer = element.getBoundingClientRect();
    return [...element.querySelectorAll("button, input, .rh-playback span")].every(control => {
      const box = control.getBoundingClientRect();
      return box.left >= outer.left && box.right <= outer.right && box.bottom <= innerHeight;
    });
  })).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("small-start.png") });
  await page.getByRole("button", { name: "Try starter pipeline" }).click();
  await expectStepsInView(page);
  const more = page.getByRole("button", { name: "More workflow actions" });
  await more.click();
  const actions = page.getByRole("dialog", { name: "Workflow actions" });
  await expect(actions.getByRole("button", { name: "Update template" })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("small-actions.png") });
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.click();
  await actions.getByRole("button", { name: "Duplicate" }).click();
  await expect(actions).toBeHidden();
  await expect(page.getByRole("tablist", { name: "Open workflows" }).getByRole("tab")).toHaveCount(2);
  await expectPanelControls(page);
  await expectStepsInView(page);
  await page.screenshot({ path: testInfo.outputPath("small-editor.png") });
  await page.getByRole("button", { name: "Close current workflow" }).click();
  await page.getByRole("button", { name: "Close tab", exact: true }).click();
  await expect(page.getByRole("tablist", { name: "Open workflows" }).getByRole("tab")).toHaveCount(1);
  await expectStepsInView(page);
});

test("keeps the starter steps readable on a portrait tablet and after rotation", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openEditor(page, testInfo);
  const preview = page.getByRole("group", { name: "Starter pipeline" });
  const collect = preview.getByRole("button", { name: "Fail collect" });
  const publish = preview.getByRole("button", { name: "Fail publish" });
  for (const portrait of [true, false]) {
    if (!portrait) await page.setViewportSize({ width: 1180, height: 820 });
    await expect.poll(async () => {
      const first = await collect.boundingBox();
      const last = await publish.boundingBox();
      if (!first || !last || first.width < 170) return false;
      return portrait ? first.x === last.x && first.y < last.y : first.x < last.x && first.y === last.y;
    }).toBe(true);
    await expect(preview).toBeInViewport({ ratio: 1 });
  }
  await collect.click();
  await expect(publish).toHaveAttribute("data-state", "blocked");
});
