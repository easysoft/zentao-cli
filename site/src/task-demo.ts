import { setIcon } from "./ui.js";
import type { setupLake } from "./lake.js";

export function setupTaskDemo(
  panel: HTMLElement,
  lake: ReturnType<typeof setupLake>,
) {
  const rows = panel.querySelectorAll<HTMLButtonElement>("[data-preview]");
  const title = panel.querySelector<HTMLElement>("#task-title")!;
  const icon = panel.querySelector<HTMLElement>("h2 [data-icon]")!;
  const message = panel.querySelector("p")!;
  const review = panel.querySelector<HTMLButtonElement>("#task-review")!;
  const reads = panel.querySelector<HTMLElement>("#task-reads")!;
  const taskId = reads.querySelector<HTMLElement>("#demo-task-id")!;
  const question = title.textContent!;
  const overview = message.textContent!;
  const story = "需求 #86「湖畔小镇」";
  const seen = new Set<HTMLButtonElement>();
  let current: HTMLButtonElement | undefined;
  let previewTimer: ReturnType<typeof setTimeout>;
  let phase: "preview" | "reviewing" | "accepted" = "preview";

  function reply(heading: string, body: string) {
    setIcon(icon, heading === question ? "caret-right" : "robot");
    title.textContent = heading;
    message.textContent = body;
  }

  function stopHighlight() {
    clearTimeout(previewTimer);
    current?.removeAttribute("aria-current");
    current = undefined;
  }

  function clearPreview() {
    stopHighlight();
    if (phase === "reviewing") return;
    if (phase === "accepted") {
      reply(`${rows.length} 项任务已完成（模拟）`, story);
    } else if (seen.size === rows.length) {
      reply(story, `${rows.length} 项任务已预览。`);
    } else {
      reply(
        question,
        seen.size ? `已预览 ${seen.size}/${rows.length} 项任务，关联需求 #86。` : overview,
      );
    }
  }

  function preview(row: HTMLButtonElement) {
    if (panel.hidden || phase === "reviewing") return;
    stopHighlight();
    current = row;
    row.setAttribute("aria-current", "true");
    if (!seen.has(row)) {
      seen.add(row);
      setIcon(row.querySelector("code [data-icon]")!, "replay");
      review.hidden = seen.size !== rows.length;
    }
    const number = row.querySelector("code")!.textContent!.trim();
    reply(`已读取 ${number} 关联的需求 #86`, row.dataset.preview!);
    // Keep the last pair of reads available after the highlight fades.
    taskId.textContent = number.slice(1);
    reads.hidden = false;
    previewTimer = setTimeout(clearPreview, 4000);
  }

  function mark(row: HTMLButtonElement, done: boolean) {
    const marker = row.querySelector<HTMLElement>('[data-icon="square"]')!;
    setIcon(marker, done ? "check" : "square");
    marker.parentElement!.replaceChildren(marker, done ? "已完成" : "未开始");
    row.classList.toggle("completed", done);
  }

  // Both entry points run the same scene action, without moving focus.
  for (const row of rows) {
    const target = document.getElementById(row.getAttribute("aria-controls")!);
    if (!(target instanceof HTMLButtonElement) || target.disabled) continue;
    row.disabled = false;
    row.addEventListener("click", () => target.click());
    target.addEventListener("click", () => preview(row));
  }

  review.addEventListener("click", () => {
    if (phase === "reviewing" || seen.size !== rows.length) return;
    if (phase === "accepted") {
      phase = "preview";
      seen.clear();
      lake?.reset();
      rows.forEach((row) => {
        setIcon(row.querySelector("code [data-icon]")!, "play");
        mark(row, false);
      });
      review.textContent = "模拟验收";
      review.hidden = reads.hidden = true;
      clearPreview();
      rows[0]!.focus({ preventScroll: true });
      return;
    }

    stopHighlight();
    phase = "reviewing";
    review.setAttribute("aria-disabled", "true");
    lake?.startReview();
    reply("模拟验收通过", "正在标记任务…");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    rows.forEach((row, index) => {
      const finish = () => {
        mark(row, true);
        if (index !== rows.length - 1) return;
        phase = "accepted";
        review.removeAttribute("aria-disabled");
        review.textContent = "重新体验";
        clearPreview();
        lake?.finishReview();
      };
      if (reduced) finish();
      else setTimeout(finish, 320 + index * 260);
    });
  });
  return clearPreview;
}
