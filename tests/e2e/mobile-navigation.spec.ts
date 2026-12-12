import { expect, test } from "@playwright/test";
import { openEditor } from "./helpers";

test.use({ viewport: { width: 390, height: 844 } });

test("keeps workspace navigation and keyboard focus available on a phone", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  const toggle = page.getByRole("button", { name: "Workspace navigation" });
  const menu = page.getByRole("navigation", { name: "Workspace", exact: true });
  const item = (name: string) => menu.getByRole("button", { name, exact: true });
  await expect(page.getByTestId("empty-canvas-launcher")).toBeVisible();
  await toggle.press("Enter");
  await expect(item("Pipelines")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(item("Profile")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await expect(item("Pipelines")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item("Workflows")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Workflows", exact: true })).toBeVisible();
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await item("Profile").click();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await item("Pipelines").click();
  await expect(page.getByTestId("empty-canvas-launcher")).toBeVisible();
  await expect(toggle).toBeFocused();
});

test("closes the compact menu and focuses the current rail item after widening", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  const toggle = page.getByRole("button", { name: "Workspace navigation" });
  await toggle.click();
  await expect(page.getByRole("button", { name: "Pipelines", exact: true })).toBeFocused();
  await page.setViewportSize({ width: 960, height: 844 });
  await expect(toggle).toBeHidden();
  await expect(page.getByTestId("platform-rail-item-pipelines")).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Workspace", exact: true })).toBeHidden();
});
