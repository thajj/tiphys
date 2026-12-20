import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";

const enabled = process.env.RUN_SHOWCASE === "1";
const appSize = { width: 1600, height: 904 };
const officialExampleUrl = "https://github.com/argoproj/argo-workflows/blob/main/examples/dag-diamond.yaml";
type Point = { x: number; y: number };
type CameraFrame = { videoSeconds: number; zoom: number; centerX: number; centerY: number; durationSeconds: number };
test.use({
  viewport: { width: 1600, height: 904 },
  deviceScaleFactor: 1,
  colorScheme: "light",
  reducedMotion: "no-preference",
  video: enabled ? { mode: "on", size: { width: 1600, height: 904 } } : "off",
});

// Presentation elements exist only in this recording. App behavior, data, and
// responses come from the compiled gateway and the browser-test service fixtures.
async function installPresentation(page: Page) {
  await page.evaluate(() => {
    const overlay = document.createElement("div");
    overlay.id = "showcase-presentation";
    overlay.setAttribute("aria-hidden", "true");
    overlay.setAttribute("popover", "manual");
    overlay.innerHTML = `
      <style>
        #showcase-cursor { position:absolute; left:0; top:0; width:22px; height:28px; opacity:0; transform:translate3d(1460px,780px,0); filter:drop-shadow(0 1px 3px rgba(0,0,0,.45)); transition:opacity .28s ease; will-change:transform; }
        #showcase-pointer { display:block; transform-origin:2px 2px; }
        #showcase-pulse { position:absolute; width:34px; height:34px; margin:-17px; border:1.5px solid rgba(37,99,235,.85); border-radius:50%; opacity:0; }
      </style>
      <div id="showcase-cursor" data-x="1460" data-y="780"><svg id="showcase-pointer" viewBox="0 0 24 30" width="22" height="28"><path d="M2 2L3 24L9 18L13 27L17 25L13 16L22 16Z" fill="#172033" stroke="#fff" stroke-width="1.25" stroke-linejoin="round"/></svg></div>
      <div id="showcase-pulse"></div>
`;
    document.body.appendChild(overlay);
    overlay.showPopover();
    // Chromium recordings omit the OS pointer. This presentation-only pointer
    // follows actual browser input, including native HTML drags and edge drags.
    const cursor = document.getElementById("showcase-cursor")!;
    const follow = (event: MouseEvent) => {
      cursor.style.opacity = "1";
      cursor.style.transform = `translate3d(${event.clientX}px,${event.clientY}px,0)`;
    };
    // Chromium does not include the operating system's HTML drag image in its
    // video. Mirror the actual dragged Library card as a presentation guide.
    let dragGuide: HTMLElement | null = null;
    document.addEventListener("dragstart", event => {
      const card = (event.target as Element).closest('#sidebar-panel [draggable="true"]');
      if (!card) return;
      dragGuide = card.cloneNode(true) as HTMLElement;
      dragGuide.removeAttribute("draggable");
      dragGuide.id = "showcase-drag-guide";
      // Theme variables are scoped to #root. Preserve the real card's computed
      // colors when moving its presentation clone into the top-layer overlay.
      const cardStyle = getComputedStyle(card);
      dragGuide.style.backgroundColor = cardStyle.backgroundColor;
      dragGuide.style.color = cardStyle.color;
      const originals = Array.from(card.querySelectorAll("*"));
      dragGuide.querySelectorAll("*").forEach((element, index) => {
        const sourceStyle = getComputedStyle(originals[index]);
        const style = (element as HTMLElement).style;
        style.color = sourceStyle.color;
        style.backgroundColor = sourceStyle.backgroundColor;
        style.borderColor = sourceStyle.borderColor;
      });
      Object.assign(dragGuide.style, { position: "absolute", left: "0", top: "0", width: cardStyle.width, opacity: ".95", border: "2px solid #2563eb", boxShadow: "0 10px 28px #0b122233", pointerEvents: "none", transform: `translate3d(${event.clientX + 16}px,${event.clientY + 16}px,0)` });
      overlay.appendChild(dragGuide);
    }, true);
    document.addEventListener("dragover", event => {
      if (dragGuide) dragGuide.style.transform = `translate3d(${event.clientX + 16}px,${event.clientY + 16}px,0)`;
    }, true);
    const clearDragGuide = () => { dragGuide?.remove(); dragGuide = null; };
    document.addEventListener("dragend", clearDragGuide, true);
    document.addEventListener("drop", clearDragGuide, true);
    document.addEventListener("mousemove", follow, true);
    document.addEventListener("dragover", follow, true);
    document.addEventListener("mousedown", event => {
      const pulse = document.getElementById("showcase-pulse")!;
      Object.assign(pulse.style, { left: `${event.clientX}px`, top: `${event.clientY}px` });
      pulse.animate([{ opacity: .55, transform: "scale(.45)" }, { opacity: 0, transform: "scale(1.45)" }], { duration: 450, easing: "ease-out" });
    }, true);
  });
}

async function raisePresentation(page: Page) {
  // Native modal dialogs enter the top layer. Keep the recorded pointer above their backdrop without changing the app's modal behavior.
  await page.evaluate(() => {
    const overlay = document.getElementById("showcase-presentation")!;
    if (overlay.matches(":popover-open")) overlay.hidePopover();
    overlay.showPopover();
  });
}

let pointer: Point = { x: 1460, y: 780 };

async function movePointer(page: Page, point: Point, milliseconds = 470) {
  const from = pointer;
  const steps = Math.max(12, Math.ceil(milliseconds / 25));
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    const eased = progress * progress * (3 - 2 * progress);
    await page.mouse.move(from.x + (point.x - from.x) * eased, from.y + (point.y - from.y) * eased);
    await page.waitForTimeout(milliseconds / steps);
  }
  pointer = point;
}

async function center(target: Locator): Promise<Point> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("The showcase control has no visible bounds");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, from: Point, to: Point) {
  await movePointer(page, from);
  await page.mouse.down();
  // Two small movements start Chromium's native HTML drag before the paced path.
  await movePointer(page, { x: from.x + 8, y: from.y + 4 }, 120);
  await movePointer(page, to, 850);
  await page.mouse.move(to.x, to.y); // Ensure a dragover at the final drop target.
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(350);
}

test("records the feature showcase through the production gateway", async ({ page }, testInfo) => {
  test.skip(!enabled, "Opt-in documentation recording: RUN_SHOWCASE=1");
  test.setTimeout(180000);
  const recordingStarted = Date.now();
  const video = page.video();
  const officialSource = await readFile("tests/e2e/fixtures/official-dag-diamond.yaml", "utf8");
  let copiedOfficialSource = false;
  let savedAuthoringDraft = false;
  let completed = false;
  const errors: string[] = [];
  const chapters: Array<{ chapter: number; title: string; description: string; videoSeconds: number }> = [];
  const camera: CameraFrame[] = [];
  const readingHolds: Array<{ scene: string; startSeconds: number; endSeconds: number }> = [];
  let cameraState = { zoom: 1, centerX: appSize.width / 2, centerY: appSize.height / 2 };
  let trimStartSeconds = 0;
  let trimEndSeconds = 0;
  page.on("pageerror", error => {
    if (new URL(page.url()).origin === new URL(testInfo.project.use.baseURL!).origin) errors.push(error.message);
  });
  page.on("response", async response => {
    if (!response.url().includes("/session/drafts/") || response.request().method() !== "PUT" || !response.ok()) return;
    const draft = await response.json();
    savedAuthoringDraft ||= draft.sessions.some((session: { nodes: Array<{ data: { label: string } }>; edges: unknown[] }) =>
      session.nodes.length === 3 && session.edges.length === 2 &&
      ["prepare", "check-api", "approve"].every(label => session.nodes.some(node => node.data.label === label)));
  });

  // Reading time begins after the camera settles, so tighter crops remain legible
  // at the embedded player size. Keep these intervals in the export's QA metadata.
  const readFor = async (scene: string, milliseconds: number) => {
    const startSeconds = (Date.now() - recordingStarted) / 1000;
    await page.waitForTimeout(milliseconds);
    readingHolds.push({ scene, startSeconds, endSeconds: (Date.now() - recordingStarted) / 1000 });
  };

  // These are export cues only. The recorded app remains at its original scale.
  const frame = (zoom = 1, centerX = appSize.width / 2, centerY = appSize.height / 2, durationSeconds = .9) => {
    const halfWidth = appSize.width / zoom / 2;
    const halfHeight = appSize.height / zoom / 2;
    const next = {
      zoom,
      centerX: Math.max(halfWidth, Math.min(appSize.width - halfWidth, centerX)),
      centerY: Math.max(halfHeight, Math.min(appSize.height - halfHeight, centerY)),
    };
    if (camera.length && Object.keys(next).every(key => next[key as keyof typeof next] === cameraState[key as keyof typeof next])) return;
    cameraState = next;
    camera.push({ videoSeconds: (Date.now() - recordingStarted) / 1000, ...next, durationSeconds });
  };

  const pointAt = async (target: Locator, click = false) => {
    const point = await center(target);
    expect(point.y).toBeLessThan(appSize.height);
    const halfWidth = appSize.width / cameraState.zoom / 2;
    const halfHeight = appSize.height / cameraState.zoom / 2;
    if (cameraState.zoom > 1 && (Math.abs(point.x - cameraState.centerX) > halfWidth - 24
      || Math.abs(point.y - cameraState.centerY) > halfHeight - 24)) {
      frame();
      await page.waitForTimeout(900);
    }
    await movePointer(page, point);
    if (click) {
      await target.click();
      await page.waitForTimeout(180);
    }
  };

  const stepName = page.getByRole("textbox", { name: "Step name", exact: true });
  const typeValue = async (target: Locator, value: string) => {
    await pointAt(target, true);
    await target.press("ControlOrMeta+A");
    if (value) await target.pressSequentially(value, { delay: 48 });
    else await target.press("Backspace");
    await target.press("Tab");
    await expect(target).toHaveValue(value);
  };
  const node = (label: string) => page.locator(".react-flow__node")
    .filter({ has: page.getByRole("heading", { name: label, exact: true }) });
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  const clearCanvasSelection = async () => {
    const point = await canvas.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      for (const y of [bounds.bottom - 100, bounds.top + 100]) for (const fraction of [.5, .25, .75]) {
        const x = bounds.left + bounds.width * fraction;
        if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane")) return { x, y };
      }
      return null;
    });
    expect(point, "A blank canvas point is available to clear selection").not.toBeNull();
    await movePointer(page, point!);
    await page.mouse.click(point!.x, point!.y);
  };
  const assertAttachedEdges = async () => {
    const errors = await page.evaluate(() => Array.from(document.querySelectorAll(".react-flow__edge")).map(edge => {
      const match = edge.getAttribute("aria-label")?.match(/^Edge from (.+) to (.+)$/);
      if (!match) throw new Error("The rendered edge is missing its source/target label");
      const path = edge.querySelector(".react-flow__edge-path") as SVGPathElement;
      const matrix = path.getScreenCTM();
      if (!matrix) throw new Error("The rendered edge has no screen transform");
      const anchor = (id: string, kind: string) => {
        const node = Array.from(document.querySelectorAll(".react-flow__node")).find(node => node.getAttribute("data-id") === id);
        const handle = node?.querySelector(`.react-flow__handle.${kind}`);
        if (!handle) throw new Error("The rendered edge has no handle");
        const box = handle.getBoundingClientRect();
        const side = ["left", "right", "top", "bottom"].find(side => handle.classList.contains(`react-flow__handle-${side}`));
        return { x: side === "left" ? box.left : side === "right" ? box.right : (box.left + box.right) / 2,
          y: side === "top" ? box.top : side === "bottom" ? box.bottom : (box.top + box.bottom) / 2 };
      };
      const start = path.getPointAtLength(0).matrixTransform(matrix);
      const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix);
      const source = anchor(match[1], "source");
      const target = anchor(match[2], "target");
      return Math.max(Math.hypot(start.x - source.x, start.y - source.y), Math.hypot(end.x - target.x, end.y - target.y));
    }));
    expect(errors.length).toBeGreaterThan(0);
    expect(Math.max(...errors), "Arrow endpoints stay attached to their handle dots").toBeLessThan(1);
  };

  const frameGraph = async () => {
    await page.waitForTimeout(850); // Wait for the app's layout/fit transition.
    await expect.poll(() => canvas.evaluate(element => {
      const area = element.getBoundingClientRect();
      const nodes = [...element.querySelectorAll(".react-flow__node")];
      return nodes.length > 0 && nodes.every(node => {
        const box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return node.contains(hit) && box.left >= area.left && box.right <= area.right &&
          box.top >= area.top && box.bottom <= area.bottom;
      });
    }), { message: "Every node remains visible beside the Library and inspector" }).toBe(true);
    if (await page.locator(".react-flow__edge").count()) await assertAttachedEdges();
  };

  const chapter = (number: number, title: string, description: string) => {
    chapters.push({ chapter: number, title, description, videoSeconds: (Date.now() - recordingStarted) / 1000 });
  };

  try {
    // These dummy credentials are scoped to the local app, never sent to GitHub.
    const localOrigin = new URL(testInfo.project.use.baseURL!).origin;
    await page.context().setExtraHTTPHeaders({});
    await page.setExtraHTTPHeaders({});
    await page.route(`${localOrigin}/**`, route => route.continue({ headers: {
      ...route.request().headers(),
      "X-Auth-Proxy-Secret": "e2e-proxy-proof-at-least-32-characters",
      "X-Auth-Request-User": `${testInfo.testId}:${testInfo.retry}`,
      "X-Auth-Request-Groups": "editors",
    } }));
    await page.goto("/");
    await expect(page.getByRole("button", { name: "New workflow", exact: true })).toBeVisible();
    await expect(page.locator(".react-flow__node")).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole("button", { name: "Dark mode", exact: true })).toBeVisible();
    await installPresentation(page);
    const library = page.getByRole("button", { name: "Library", exact: true });
    if (!await page.locator("#sidebar-panel").isVisible()) await library.click();
    const card = (label: string) => page.getByRole("button", { name: `Add ${label} step`, exact: true });
    await expect(card("Container")).toBeVisible();

    chapter(1, "Configure a container", "Drag a container onto the canvas. Set its image to busybox:1.37.");
    await page.waitForTimeout(400);
    trimStartSeconds = (Date.now() - recordingStarted) / 1000;
    chapters[0].videoSeconds = trimStartSeconds;
    frame(1, 800, 452, 0);
    await readFor("Empty canvas and component library", 2000);
    const addStep = async (label: string, index: number) => {
      // Each drop and inspector resize refits the graph. Leave room for the
      // handles by placing the next step beside the current rightmost step.
      const point = await canvas.evaluate(element => {
        const area = element.getBoundingClientRect();
        const previous = [...element.querySelectorAll(".react-flow__node")]
          .map(node => node.getBoundingClientRect()).sort((a, b) => b.right - a.right)[0];
        return previous
          ? { x: previous.right + 48, y: previous.top + previous.height / 2 }
          : { x: area.left + area.width * .1, y: area.top + area.height * .35 };
      });
      await drag(page, await center(card(label)), point);
      await expect(page.locator(".react-flow__node")).toHaveCount(index + 1);
      await expect(page.locator("#config-panel")).toBeVisible();
      await page.waitForTimeout(450);
    };

    await addStep("Container", 0);
    await expect(stepName).toHaveValue("Container");
    frame(1.32, 1100, 400);
    await page.waitForTimeout(900);
    await typeValue(stepName, "prepare");
    await typeValue(page.getByRole("textbox", { name: "Image", exact: true }), "busybox:1.37");
    await expect(page.locator("#config-panel .monaco-editor .view-lines")).toContainText("echo hello");
    await readFor("Container settings", 1800);
    frame();
    await page.waitForTimeout(900);
    // Keep disconnected nodes readable while adding and wiring each step.
    const trace = page.getByRole("button", { name: "Trace dependencies" });
    if (await trace.getAttribute("aria-pressed") === "true") await pointAt(trace, true);
    chapter(2, "Check the API", "Keep the default GET method and enter the endpoint URL.");
    await addStep("HTTP Request", 1);
    await expect(stepName).toHaveValue("HTTP Req");
    frame(1.32, 1100, 400);
    await page.waitForTimeout(900);
    await typeValue(stepName, "check-api");
    await typeValue(page.getByPlaceholder("https://api...", { exact: true }), "https://example.com");
    await expect(page.locator("#config-panel select")).toHaveValue("GET");
    await readFor("HTTP method and URL", 1800);
    frame();
    await page.waitForTimeout(900);
    chapter(3, "Wait for approval", "Clear the timeout so the workflow waits for a person to resume it.");
    await addStep("Suspend", 2);
    await expect(stepName).toHaveValue("Pause");
    frame(1.32, 1100, 400);
    await page.waitForTimeout(900);
    await typeValue(stepName, "approve");
    await typeValue(page.getByPlaceholder("60s", { exact: true }), "");
    await expect(node("approve")).toContainText("Forever");
    await readFor("Manual approval has no time limit", 1600);
    frame();
    await page.waitForTimeout(900);
    chapter(4, "Connect the steps", "Run the API check after preparation. Wait for approval after the check.");
    for (const [index, [from, to]] of [["prepare", "check-api"], ["check-api", "approve"]].entries()) {
      await drag(page, await center(node(from).locator(".react-flow__handle.source")), await center(node(to).locator(".react-flow__handle.target")));
      await expect(page.locator(".react-flow__edge")).toHaveCount(index + 1);
      await page.waitForTimeout(650);
    }
    await pointAt(page.getByRole("button", { name: "Auto-arrange layout", exact: true }), true);
    await frameGraph();
    await page.screenshot({ path: testInfo.outputPath("connected-workflow.png") });
    await readFor("Connected horizontal workflow", 1800);
    await pointAt(page.getByRole("button", { name: "Toggle layout direction", exact: true }), true);
    await frameGraph();
    await readFor("Connected vertical workflow", 2000);
    chapter(5, "Review the YAML", "Check the generated Argo manifest beside the workflow.");
    await pointAt(node("prepare"), true);
    await pointAt(page.getByRole("button", { name: "YAML", exact: true }), true);
    await expect(page.locator(".monaco-editor .view-lines")).toContainText("busybox:1.37");
    await expect(page.getByText("0 errors", { exact: true })).toBeVisible();
    await frameGraph();
    frame(1.32, 1100, 400);
    await page.waitForTimeout(900);
    await readFor("Generated Argo YAML", 3000);
    frame();
    await page.waitForTimeout(900);
    await expect.poll(() => savedAuthoringDraft, { message: "The authored workflow was saved before importing YAML" }).toBe(true);

    chapter(6, "Import a second workflow", "Paste dag-diamond.yaml into a new tab to keep the first draft.");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: localOrigin });
    await page.evaluate(source => navigator.clipboard.writeText(source), officialSource);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(officialSource);
    copiedOfficialSource = true;
    await clearCanvasSelection();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(page.getByRole("dialog")).toContainText("pasted-workflow.yaml");
    await raisePresentation(page);
    await readFor("YAML import choice", 1800);
    await pointAt(page.getByRole("button", { name: /^Open in New Tab/ }), true);
    await expect(page.locator(".react-flow__node")).toHaveCount(4);
    await expect(page.locator(".react-flow__edge")).toHaveCount(4);
    for (const label of ["A", "B", "C", "D"]) await expect(node(label)).toBeVisible();
    await pointAt(page.getByRole("button", { name: "Toggle layout direction", exact: true }), true);
    await frameGraph();
    await readFor("Imported diamond workflow", 2500);
    await pointAt(node("A"), true);
    await pointAt(page.getByRole("button", { name: "YAML", exact: true }), true);
    await expect(page.locator(".monaco-editor .view-lines")).toContainText("diamond");
    await expect(page.getByText("0 errors", { exact: true })).toBeVisible();
    await frameGraph();
    await page.screenshot({ path: testInfo.outputPath("imported-graph-yaml.png") });
    await readFor("Imported graph and generated YAML", 2200);
    chapter(7, "Rehearse a failure", "What happens to C and D if B fails? Test it in the browser.");
    frame();
    await pointAt(page.getByRole("tab", { name: "Rehearse" }), true);
    await readFor("Parallel branches", 2400);
    await pointAt(page.getByRole("button", { name: "Inspect B", exact: true }), true);
    await pointAt(page.getByRole("button", { name: "Fail step", exact: true }), true);
    await expect(page.getByRole("button", { name: "Inspect D", exact: true })).toHaveAttribute("data-state", "blocked");
    await expect(page.getByRole("button", { name: "Inspect C", exact: true })).toHaveAttribute("data-state", "succeeded");
    chapter(8, "C finishes. D stays blocked.", "C runs independently of B. D needs both branches to succeed.");
    await readFor("C finishes and D is blocked", 5000);
    expect(errors).toEqual([]);
    trimEndSeconds = (Date.now() - recordingStarted) / 1000;
    completed = true;

  } finally {
    if (!completed && !page.isClosed()) await page.screenshot({ path: testInfo.outputPath("incomplete-showcase.png") }).catch(() => {});
    trimEndSeconds ||= (Date.now() - recordingStarted) / 1000;
    const timingPath = testInfo.outputPath("showcase-timing.json");
    await writeFile(timingPath, JSON.stringify({
      timingBasis: "Seconds since test body began, immediately after the video page fixture was created; trim points are approximate.",
      startSeconds: trimStartSeconds, endSeconds: trimEndSeconds, durationSeconds: trimEndSeconds - trimStartSeconds, chapters,
      cameraCoordinateSpace: { width: appSize.width, height: appSize.height, origin: "top-left", units: "source pixels" },
      camera, readingHolds, completed,
      capture: { kind: "continuous-browser-video", nativeFrameRate: 25, reducedMotion: "no-preference", actions: "Native mouse drag, paced typing, local Argo example, and keyboard paste" },
      source: { url: officialExampleUrl, fixture: "tests/e2e/fixtures/official-dag-diamond.yaml", copiedAndVerified: copiedOfficialSource },
    }, null, 2));
    await testInfo.attach("showcase-timing.json", { path: timingPath, contentType: "application/json" });
    await page.close();
    if (video) await testInfo.attach("showcase.webm", { path: await video.path(), contentType: "video/webm" });
  }
});
