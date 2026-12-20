import { expect, type Page, type TestInfo } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function openEditor(page: Page, testInfo: TestInfo) {
  await page.setExtraHTTPHeaders({
    "X-Auth-Proxy-Secret": "e2e-proxy-proof-at-least-32-characters",
    "X-Auth-Request-User": `${testInfo.testId}:${testInfo.retry}`,
    "X-Auth-Request-Groups": "editors",
  });
  await page.goto("/");
}

export async function importSample(page: Page, name = "hello-pipeline") {
  const source = (await readFile("examples/hello-workflow.yaml", "utf8")).replace("hello-pipeline-", `${name}-`);
  // Wait for the app to mount its paste handler after the gateway loads.
  await expect(page.getByRole("region", { name: "Workflow canvas" })).toBeVisible();
  await page.evaluate(source => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", source);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
  }, source);
  await page.getByRole("button", { name: /Replace Current/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  await expect(page.locator(".react-flow__node").filter({ hasText: "publish" })).toBeVisible();
}

// Check each edge and the hit target. Intersection ratios lose precision on zoomed nodes.
export async function expectStepsInView(page: Page, count = 4) {
  await expect.poll(() => page.locator(".react-flow").evaluate((canvas, expected) => {
    const bounds = canvas.getBoundingClientRect();
    const nodes = [...canvas.querySelectorAll(".react-flow__node")];
    const left = Math.max(0, bounds.left), top = Math.max(0, bounds.top);
    const right = Math.min(innerWidth, bounds.right), bottom = Math.min(innerHeight, bounds.bottom);
    return nodes.length === expected && nodes.every(node => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return node.contains(hit) && box.left >= left && box.top >= top &&
        box.right <= right && box.bottom <= bottom;
    });
  }, count)).toBe(true);
}
