import { expect, test, type Locator } from "@playwright/test";
import { importSample, openEditor } from "./helpers";

async function expectRing(target: Locator, color: string) {
  await expect(target).toBeFocused();
  await expect(target).toHaveCSS("outline-style", "solid");
  await expect(target).toHaveCSS("outline-width", "2px");
  await expect(target).toHaveCSS("outline-color", color);
  await expect(target).toHaveCSS("outline-offset", "2px");
}

test("shows keyboard focus on graph connections, steps and a drag selection", async ({ page }, testInfo) => {
  await openEditor(page, testInfo);
  await importSample(page, "graph-focus");
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  const accent = await canvas.evaluate(element => {
    const channels = getComputedStyle(element).getPropertyValue("--wb-color-accent-primary");
    return `rgb(${channels.trim().split(/\s+/).join(", ")})`;
  });
  await canvas.focus();
  await page.keyboard.press("Tab");
  const connection = canvas.locator(".react-flow__edge:focus-visible");
  await expect(connection).toBeFocused();
  const path = connection.locator(".react-flow__edge-path");
  await expect(path).toHaveCSS("stroke", accent);
  await expect(path).toHaveCSS("stroke-width", "4px");
  await expect(path).toHaveCSS("opacity", "1");

  const step = canvas.locator(".react-flow__node:focus-visible");
  for (let i = 0; i < 12 && !(await step.count()); i++) await page.keyboard.press("Tab");
  await expectRing(step, accent);
  await expect(step).toHaveCSS("opacity", "1");

  // React Flow transfers focus to the selection after a Shift drag so that
  // the user can move the selected nodes together with the arrow keys.
  const pane = canvas.locator(".react-flow__pane");
  const box = (await pane.boundingBox())!;
  await page.keyboard.down("Shift");
  await expect(pane).toHaveClass(/\bselection\b/);
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 8, box.y + box.height - 8, { steps: 12 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expectRing(canvas.locator(".react-flow__nodesselection-rect"), accent);
});
