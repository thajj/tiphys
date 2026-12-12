import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { importSample, openEditor } from "./helpers";

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, colorScheme: "dark", reducedMotion: "reduce" });

async function frameGraph(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole("button", { name: "fit view", exact: true }).click();
  await page.mouse.move(600, 24);
  await expect.poll(() => page.locator(".react-flow").evaluate(canvas => {
    const viewport = canvas.getBoundingClientRect();
    const nodes = [...canvas.querySelectorAll(".react-flow__node")];
    return nodes.length > 0 && nodes.every(node => {
      const box = node.getBoundingClientRect();
      return box.left >= viewport.left && box.top >= viewport.top &&
        box.right <= viewport.right && box.bottom <= viewport.bottom;
    });
  })).toBe(true);
}

async function capture(page: Page, testInfo: TestInfo, name: string, graph = true) {
  await page.evaluate(() => document.fonts.ready);
  if (graph) await frameGraph(page);
  const path = testInfo.outputPath(name);
  await page.screenshot({ path, animations: "disabled" });
  await testInfo.attach(name, { path, contentType: "image/png" });
  if (process.env.UPDATE_DOC_SCREENSHOTS === "1") {
    await mkdir("docs/images", { recursive: true });
    await page.screenshot({ path: `docs/images/${name}`, animations: "disabled" });
  }
}

test("captures the imported workflow canvas and local YAML inspector", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && /monaco|worker|validation|Content Security Policy/i.test(message.text())) errors.push(message.text());
  });
  await openEditor(page, testInfo);
  await expect(page.getByText("AI disabled", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Analyze with AI", exact: true })).toBeEnabled();
  await importSample(page);
  await page.getByRole("button", { name: "fit view", exact: true }).click();
  await page.locator(".react-flow__node").filter({ hasText: "publish" }).click();
  await expect(page.locator('input[value="python:3.13-alpine"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask AI", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit with AI", exact: true })).toBeEnabled();
  await capture(page, testInfo, "workflow-builder.png");
  await page.getByRole("button", { name: "YAML", exact: true }).click();
  await expect(page.locator(".monaco-editor").first()).toBeVisible({ timeout: 30000 });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("apiVersion:");
  await expect.poll(async () => (await page.locator(".monaco-editor").first().boundingBox())?.height || 0).toBeGreaterThan(200);
  await expect(page.getByText("0 errors", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await capture(page, testInfo, "yaml-editor.png");
  expect(errors).toEqual([]);
  // Verify that the language worker actually validates content; a mounted
  // editor and its initial "0 errors" label alone do not prove it is working.
  await page.locator(".monaco-editor .view-lines").click({ position: { x: 100, y: 10 } });
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText("apiVersion: : invalid");
  await expect(page.getByText(/^[1-9]\d* errors$/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("button", { name: "Apply to pipeline", exact: true })).toBeDisabled();
  expect(errors).toEqual([]);
});

test("demonstrates enabled AI generation and workflow analysis", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await openEditor(page, testInfo);
  await importSample(page);
  await page.getByRole("button", { name: "fit view", exact: true }).click();
  await page.locator(".react-flow__node").filter({ hasText: "publish" }).click();
  await page.getByRole("button", { name: "Ask AI", exact: true }).click();
  await page.getByRole("textbox", { name: "Describe the workflow" }).fill(
    "Create a four-step Python pipeline: collect sample records, validate and transform them in parallel, then publish a summary. Use a 120-second deadline and clean up completed runs after five minutes.",
  );
  await expect(page.getByRole("button", { name: "Generate Workflow", exact: true })).toBeEnabled();
  await capture(page, testInfo, "ai-assistant.png");
  const generated = page.waitForResponse(response => response.url().endsWith("/ai/workflow/generate") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Generate Workflow", exact: true }).click();
  expect((await generated).status()).toBe(200);
  await expect(page.getByRole("dialog")).toContainText("AI Generated Workflow");
  await page.getByRole("button", { name: /Replace Current/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  const analyzed = page.waitForResponse(response => response.url().endsWith("/ai/workflow/analyze") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Analyze with AI", exact: true }).click();
  const response = await analyzed;
  expect(response.status()).toBe(200);
  const { content } = await response.json();
  expect(content.length).toBeGreaterThan(100);
  await expect(page.getByRole("dialog")).toContainText(content);
  await page.getByRole("button", { name: "Close Report", exact: true }).click();
  await frameGraph(page);
  await page.locator(".react-flow__node").filter({ hasText: "publish" }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Edit with AI", exact: true }).click();
  await page.getByPlaceholder(/^e.g. Change image/).fill("Add three retries with bounded backoff and explicit CPU and memory budgets.");
  const edited = page.waitForResponse(response => response.url().endsWith("/ai/workflow/edit-node") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Apply AI instruction", exact: true }).click();
  expect((await edited).status()).toBe(200);
  await expect(page.getByPlaceholder("Describe what this step does...")).toHaveValue("Retry transient failures with bounded backoff and explicit CPU and memory budgets.");
  expect(errors).toEqual([]);
});

test("captures the starter rehearsal with one failed branch", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  const launcher = page.getByTestId("empty-canvas-launcher");
  await launcher.getByRole("button", { name: "Fail validate" }).click();
  await launcher.getByRole("button", { name: "View timeline" }).click();
  const timeline = page.getByRole("region", { name: "Run timeline" });
  await expect(timeline.getByRole("button", { name: "Inspect publish" })).toHaveAttribute("data-state", "blocked");
  await expect(timeline.getByRole("button", { name: "Inspect transform" })).toHaveAttribute("data-state", "succeeded");
  await page.mouse.move(600, 24);
  await capture(page, testInfo, "workflow-rehearsal.png", false);
});
