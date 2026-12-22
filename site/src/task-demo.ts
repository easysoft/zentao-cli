import type { setupLake, TownCue } from "./lake.js";

export type Topic = "task" | "story" | "bug";

// Times are relative to sending the current request.
interface Beat {
  at: number;
  source?: string;
  command?: Topic | "task-get" | "story-get";
  reply?: string;
  cue?: TownCue;
  rows?: number;
  completed?: number;
}

interface Turn {
  request: string;
  topic: Topic;
  task?: number;
  duration: number;
  beats: Beat[];
}

export const town: Turn[] = [
  {
    request: "查一下禅道，湖畔小镇还差什么？",
    topic: "task",
    duration: 2520,
    beats: [
      { at: 0, source: "正在查询禅道任务", command: "task", cue: "morning" },
      { at: 840, source: "正在整理小镇的待办任务" },
      { at: 1320, source: "湖畔小镇还有 3 项任务", rows: 1 },
      { at: 1720, rows: 2 },
      { at: 2120, rows: 3 },
    ],
  },
  {
    request: "开工前，找找和小镇有关的需求。",
    topic: "story",
    duration: 2360,
    beats: [
      { at: 0, source: "正在查询禅道需求", command: "story" },
      { at: 900, source: "正在匹配标题中的「小镇」", cue: "survey" },
      { at: 1650, source: "找到 2 条相关需求", rows: 1 },
      { at: 2010, rows: 2 },
    ],
  },
  {
    request: "按需求 #86 做任务 #108，让风车带动帆船。",
    topic: "task",
    task: 108,
    duration: 4070,
    beats: [
      { at: 0, source: "正在读取任务 #108", command: "task-get" },
      { at: 880, source: "正在核对关联需求 #86", command: "story-get" },
      {
        at: 1630,
        source: "风车和帆船已联动",
        reply: "风车一转，帆船就借风加速。",
        cue: "wind",
      },
    ],
  },
  {
    request: "按任务 #109 的图纸，建好东岸展馆。",
    topic: "task",
    task: 109,
    duration: 4680,
    beats: [
      { at: 0, source: "正在读取任务 #109 的施工图", command: "task-get" },
      {
        at: 980,
        source: "已从禅道读取施工图",
        reply: "三座展馆沿湖排开，给双塔留出位置。",
        cue: "halls",
      },
      { at: 4360, source: "东岸三座展馆已建成" },
    ],
  },
  {
    request: "继续做任务 #112，补齐建筑，点亮两岸。",
    topic: "task",
    task: 112,
    duration: 5450,
    beats: [
      { at: 0, source: "正在读取任务 #112", command: "task-get" },
      {
        at: 1000,
        source: "正在建设湖畔小镇",
        reply: "西岸添一间小屋，东岸建起双塔。",
        cue: "buildings",
      },
      {
        at: 3120,
        source: "正在调试两岸灯光",
        reply: "夜幕降临，窗灯和塔环亮起来了。",
        cue: "dusk",
      },
      { at: 5150, source: "小镇已建成" },
    ],
  },
  {
    request: "查查小镇的 Bug，修好再验收。",
    topic: "bug",
    duration: 5650,
    beats: [
      { at: 0, source: "正在查询未解决的 Bug", command: "bug" },
      { at: 940, source: "找到 2 个未解决的 Bug", rows: 1, completed: 0 },
      { at: 1320, rows: 2 },
      { at: 1450, source: "正在检查风停后的船速", cue: "check-wind" },
      { at: 3740, source: "正在检查窗灯和倒影", cue: "check-lights" },
      { at: 4830, completed: 1 },
      { at: 5270, source: "两个 Bug 都已通过复测（模拟）", completed: 2 },
    ],
  },
  {
    request: "验收通过，把这三项任务标为完成。",
    topic: "task",
    duration: 3100,
    beats: [
      { at: 0, source: "正在核对验收结果", command: "task", cue: "review" },
      { at: 980, source: "正在更新禅道任务", rows: 3, completed: 0 },
      { at: 1560, completed: 1 },
      { at: 2140, completed: 2 },
      {
        at: 2720,
        source: "三项任务已同步到禅道（模拟）",
        completed: 3,
        cue: "fireworks",
      },
    ],
  },
];

// Replaying cancels the visible effects and the callback that would unlock
// the next request.
export class Conversation {
  private index = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private readonly turns: readonly Turn[],
    private readonly show: (beat: Beat) => void,
    private readonly ready: () => void,
  ) {}

  get finished() {
    return this.index === this.turns.length;
  }

  get next() {
    return this.timers.length ? undefined : this.turns[this.index];
  }

  send(reduced: boolean) {
    const turn = this.next;
    if (!turn) return;
    for (const beat of turn.beats) {
      if (reduced || !beat.at) this.show(beat);
      else this.timers.push(setTimeout(() => this.show(beat), beat.at));
    }
    const finish = () => {
      this.timers = [];
      this.index++;
      this.ready();
    };
    if (reduced) finish();
    else this.timers.push(setTimeout(finish, turn.duration));
  }

  reset() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.index = 0;
  }
}

// Only opening the invitation starts a countdown. Replays stay manual.
export function startFirstSendCountdown(send: HTMLButtonElement) {
  const counter = send.querySelector(".send-countdown")!;
  let remaining = 5;
  counter.textContent = `${remaining}s`;
  const timer = setInterval(() => {
    if (--remaining > 0) {
      counter.textContent = `${remaining}s`;
      return;
    }
    stop();
    send.click();
  }, 1000);

  function stop() {
    clearInterval(timer);
    counter.textContent = "";
    send.removeEventListener("click", stop);
    send.removeEventListener("blur", stop);
  }
  send.addEventListener("click", stop);
  send.addEventListener("blur", stop);
  return stop;
}

export function setupTaskDemo(
  lake: ReturnType<typeof setupLake>,
  setPrompt: (topic: Topic) => void,
  setChatOpen: (open: boolean) => void,
) {
  const invite = document.querySelector<HTMLButtonElement>(".chat-invite")!;
  const hand = invite.querySelector(".invite-hand")!;
  const panel = document.getElementById(invite.getAttribute("aria-controls")!)!;
  const chat = new Conversation(town, show, ready);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const question = panel.querySelector<HTMLElement>(".question")!;
  const answer = panel.querySelector<HTMLElement>(".answer")!;
  const source = answer.querySelector(".agent-source span")!;
  const reply = answer.querySelector<HTMLElement>(".agent-reply")!;
  const message = reply.querySelector("p")!;
  const intro = { source: source.textContent, message: message.textContent };
  const commands = answer.querySelector<HTMLElement>(".chat-commands")!;
  const taskId = document.getElementById("demo-task-id")!;
  const request = panel.querySelector<HTMLElement>(".composer p")!;
  const send = panel.querySelector<HTMLButtonElement>(".send")!;
  const restart = panel.querySelector<HTMLButtonElement>(".restart")!;
  const close = panel.querySelector<HTMLButtonElement>(".close-chat")!;
  let cancelCountdown: () => void;
  let results = document.getElementById("results-task")!;

  function markRows(completed?: number) {
    const bugs = results.id === "results-bug";
    const pending = bugs ? "激活" : completed === undefined ? "未开始" : "等待中";
    const resolved = bugs ? "已修复" : "已完成";
    results.querySelectorAll("li").forEach((row, i) => {
      const done = completed !== undefined && i < completed;
      row.classList.toggle("completed", done);
      row.lastElementChild!.textContent = done ? resolved : pending;
    });
  }

  function clearReply() {
    message.hidden = results.hidden = commands.hidden = true;
    for (const line of commands.querySelectorAll<HTMLElement>(".command-line"))
      line.hidden = true;
  }

  function ready() {
    const { finished, next } = chat;
    delete panel.dataset.busy;
    panel.classList.toggle("finished", finished);
    reply.removeAttribute("aria-busy");
    send.removeAttribute("aria-disabled");
    // Keep clauses together on narrow screens, including after sending.
    const text = next?.request ?? "本次对话已结束";
    const clauses = text.match(/[^，]+，?/gu)!.map((part) => {
      const clause = document.createElement("span");
      clause.textContent = part;
      return clause;
    });
    request.replaceChildren(...clauses);
    send.querySelector("span")!.textContent = finished ? "重新体验" : "发送";
    restart.hidden = question.hidden || finished;
  }

  function reset() {
    chat.reset();
    for (const bubble of [question, answer])
      bubble.getAnimations().forEach((animation) => animation.cancel());
    lake?.reset();
    clearReply();
    results = document.getElementById("results-task")!;
    markRows();
    setPrompt("task");
    question.hidden = true;
    message.hidden = false;
    source.textContent = intro.source;
    message.textContent = intro.message;
    ready();
    const target = panel.inert ? invite : send;
    target.focus({ preventScroll: true });
  }

  function show(beat: Beat) {
    if (beat.cue) lake?.play(beat.cue);
    if (beat.source) source.textContent = beat.source;
    if (beat.command) {
      const code = document.getElementById(`demo-${beat.command}`)!;
      code.closest<HTMLElement>(".command-line")!.hidden = false;
      commands.hidden = false;
    }
    if (beat.reply) {
      // Reserve the final line breaks while the words appear.
      const letters = Array.from(beat.reply, (char, i) => {
        const letter = document.createElement("span");
        letter.textContent = char;
        letter.style.animationDelay = `${i * 38}ms`;
        return letter;
      });
      message.replaceChildren(...letters);
      message.hidden = false;
    }
    if (beat.rows !== undefined) {
      results.hidden = false;
      results.querySelectorAll("li").forEach((row, i) => {
        row.hidden = i >= beat.rows!;
      });
    }
    if (beat.completed !== undefined) markRows(beat.completed);
  }

  function submit() {
    if (chat.finished) return reset();
    const current = chat.next;
    if (!current) return;
    panel.dataset.busy = "";
    send.setAttribute("aria-disabled", "true");
    restart.hidden = false;
    question.querySelector("p")!.replaceChildren(...request.childNodes);
    question.hidden = false;
    reply.setAttribute("aria-busy", "true");
    clearReply();
    request.textContent = "Agent 正在处理…";
    results = document.getElementById(`results-${current.topic}`)!;
    if (current.task) taskId.textContent = String(current.task);
    setPrompt(current.topic);
    if (!reduced.matches) {
      question.animate(
        [
          { transform: "translateY(16px)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 200, easing: "ease-out" },
      );
      answer.animate(
        [
          { transform: "translateY(8px)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { delay: 150, duration: 200, fill: "backwards", easing: "ease-out" },
      );
    }
    chat.send(reduced.matches);
  }

  invite.addEventListener("click", () => {
    invite.hidden = true;
    setChatOpen(true);
    panel.inert = false;
    send.append(hand);
    send.focus({ preventScroll: true });
    cancelCountdown = startFirstSendCountdown(send);
    panel.scrollIntoView({
      block: "nearest",
      behavior: reduced.matches ? "instant" : "smooth",
    });
  });
  send.addEventListener("click", submit);
  restart.addEventListener("click", reset);
  close.addEventListener("click", () => {
    cancelCountdown();
    panel.inert = true;
    invite.append(hand);
    invite.hidden = false;
    reset();
    setChatOpen(false);
    panel.closest(".hero")!.scrollIntoView({
      behavior: reduced.matches ? "instant" : "smooth",
    });
  });
  ready();
}
