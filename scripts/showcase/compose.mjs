import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const escapeText = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Keep the browser recording at native resolution. HyperFrames renders only
// the independent caption track, so camera crops never move the text.
export async function compose(directory, timing, start, duration) {
  if (!timing.completed || !timing.chapters?.length) throw new Error("A completed showcase recording is required");
  const template = await readFile(new URL("./captions.html", import.meta.url), "utf8");
  const mark = await readFile(new URL("../../apps/workflow-builder/public/brand/tiphys-mark-light.svg", import.meta.url), "utf8");
  const steps = timing.chapters.map(({title, description, videoSeconds}, i) => {
    if (!Number.isFinite(videoSeconds)) throw new Error("Invalid chapter time");
    const cue = Math.max(0, videoSeconds - start);
    const next = timing.chapters[i + 1];
    const until = next ? Math.min(duration, next.videoSeconds - start + .28) : duration;
    if (until <= cue) return "";
    return `<div class="step clip" id="step${i}" data-start="${cue}" data-duration="${until - cue}" data-track-index="${i}">
      <span class="number">${String(i + 1).padStart(2, "0")}</span>
      <div><strong>${escapeText(title)}</strong><div class="detail">${escapeText(description)}</div></div>
    </div>`;
  });
  const html = template.replaceAll("DURATION", String(duration))
    .replace("MARK", () => mark.replace("<svg ", '<svg width="52" height="52" '))
    .replace("CHAPTERS", () => steps.join("\n"));
  const response = await fetch("https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js");
  const gsap = new Uint8Array(await response.arrayBuffer());
  if (createHash("sha256").update(gsap).digest("hex") !== "c174bfce53a729418d57a8ad8625e7247c793a22fef8e2851e3cfa3de9cd8280") {
    throw new Error("Could not verify GSAP 3.14.2");
  }
  await writeFile(path.join(directory, "gsap.min.js"), gsap);
  await writeFile(path.join(directory, "index.html"), html);
}
