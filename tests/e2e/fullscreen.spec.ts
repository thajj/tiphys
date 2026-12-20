import { expect, test, type Page } from "@playwright/test";
import { expectStepsInView, importSample, openEditor } from "./helpers";

test.use({ viewport: { width: 954, height: 942 } });

async function addStep(page: Page, name: string) {
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: `Add ${name} step`, exact: true }).click();
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(1);
}

async function expand(page: Page, field: string) {
  const trigger = page.getByRole("button", { name: `Expand ${field}`, exact: true });
  await trigger.click();
  const dialog = page.getByTestId("node-fullscreen-editor");
  await expect(dialog).toHaveAccessibleName(new RegExp(field, "i"));
  await expect(dialog.locator(".monaco-editor textarea.inputarea")).toBeFocused();
  const lines = dialog.locator(".monaco-editor .view-lines");

  async function close(action: "Cancel" | "Save and close" | "Escape" | "ControlOrMeta+s") {
    if (action === "Escape" || action === "ControlOrMeta+s") await page.keyboard.press(action);
    else await dialog.getByRole("button", { name: action, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }

  return { dialog, lines, close };
}

async function replaceText(page: Page, text: string) {
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

test("edits a command across the viewport without sending editor shortcuts to the graph", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await addStep(page, "Container");
  const { dialog, lines, close } = await expand(page, "container command");
  await expect(lines).toContainText("hello");

  // Check the actual editable area as well as the dialog. A full-size backdrop can hide a clipped editor.
  await expect.poll(() => dialog.evaluate(element => {
    const box = element.getBoundingClientRect();
    const editor = element.querySelector(".monaco-editor")!.getBoundingClientRect();
    return Math.abs(box.left) <= 1 && Math.abs(box.top) <= 1 &&
      Math.abs(box.right - innerWidth) <= 1 && Math.abs(box.bottom - innerHeight) <= 1 &&
      editor.width >= innerWidth * 0.85 && editor.height >= innerHeight * 0.7 &&
      editor.left >= 0 && editor.top >= 0 && editor.right <= innerWidth + 1 && editor.bottom <= innerHeight + 1;
  })).toBe(true);

  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(lines).not.toContainText("hello");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(lines).toContainText("hello");
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(1);
  await replaceText(page, 'echo "release-ready"');
  await expect(lines).toContainText("release-ready");
  await page.screenshot({ path: testInfo.outputPath("expanded-command.png") });
  await close("Save and close");

  const inline = page.getByTestId("workflow-inspector-drawer").locator(".monaco-editor .view-lines");
  await expect(inline).toContainText("release-ready");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(inline).toContainText("hello");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(inline).toContainText("release-ready");

  const reopened = await expand(page, "container command");
  await replaceText(page, "echo discard");
  await expect(reopened.lines).toContainText("discard");
  await reopened.close("Cancel");
  await expect(inline).toContainText("release-ready");
});

test("Escape discards script edits and keeps the step inspector open", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page, "fullscreen-script");
  await page.locator(".react-flow__node").filter({ hasText: "publish" }).click();
  const { lines, close } = await expand(page, "source code");
  await expect(lines).toContainText("Tiphys");
  await replaceText(page, 'print("discard")');
  await expect(lines).toContainText("discard");
  await close("Escape");
  await expect(page.getByTestId("workflow-inspector-drawer").locator(".monaco-editor .view-lines")).toContainText("Tiphys");
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
});

test("saves resource YAML back to the selected step", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await addStep(page, "K8s Resource");
  const { lines, close } = await expand(page, "resource manifest");
  await expect(lines).toContainText("my-config");
  const save = page.getByRole("button", { name: "Save and close", exact: true });
  await replaceText(page, "kind: : invalid");
  await expect(save).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(save).toBeVisible();
  await expect(page.getByTestId("node-fullscreen-editor").getByRole("alert")).toContainText("Line");
  await replaceText(page, "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: release-config");
  await expect(lines).toContainText("release-config");
  await expect(save).toBeEnabled();
  await close("ControlOrMeta+s");
  await expect(page.getByTestId("workflow-inspector-drawer").locator(".monaco-editor .view-lines")).toContainText("release-config");
});

test("keeps the command draft and save action visible when the window narrows", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await addStep(page, "Container");
  const { dialog, lines, close } = await expand(page, "container command");
  await replaceText(page, "echo preserved");
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(dialog.getByRole("button", { name: "Save and close" })).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator(".monaco-editor")).toHaveCSS("width", "320px");
  await expect(lines).toContainText("preserved");
  await page.screenshot({ path: testInfo.outputPath("narrow-command.png") });
  await close("Save and close");
  await expect(page.getByTestId("workflow-inspector-drawer").locator(".view-lines")).toContainText("preserved");
  await expect(page.getByRole("button", { name: "Ask AI", exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("workflow-inspector-drawer").locator(".monaco-editor")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("narrow-container.png") });
  await page.getByRole("button", { name: "Close inspector", exact: true }).click();
  await expect(page.getByRole("button", { name: "Library", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expectStepsInView(page, 1);
});

test("expands the workflow YAML editor without losing changes or undo history", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page, "fullscreen-yaml");
  await page.getByRole("button", { name: "Toggle inspector" }).click();
  await page.getByRole("button", { name: "YAML", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const source = page.locator(".monaco-editor textarea.inputarea");
  await source.focus();
  // A newline starts its own undo group in Monaco. Make one edit on the first line.
  await page.keyboard.press("End");
  await page.keyboard.insertText(" # expand-this-draft");
  const trigger = page.getByRole("button", { name: "Expand YAML editor" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Workflow Manifest" });
  const editor = dialog.locator(".monaco-editor");
  await expect(editor.locator(".view-lines")).toContainText("expand-this-draft");
  await expect(editor).toHaveCSS("width", "954px");
  await page.screenshot({ path: testInfo.outputPath("workflow-yaml.png") });
  await source.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor.locator(".view-lines")).not.toContainText("expand-this-draft");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(editor.locator(".view-lines")).toContainText("expand-this-draft");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("expand-this-draft");
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
});
