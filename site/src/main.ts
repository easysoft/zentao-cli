import { copyCommand } from "./ui.js";
import { setupLake } from "./lake.js";
import { setupTaskDemo } from "./task-demo.js";

const picker = document.querySelector<HTMLSelectElement>("#agent-picker")!;
const install = document.querySelector<HTMLDetailsElement>(".install")!;
const installNote = document.getElementById("install-note")!;
const agentNote = installNote.textContent;
const share = document.querySelector<HTMLButtonElement>("#copy-guide")!;
const methods = document.querySelector<HTMLElement>(".method-options")!;
const choices = methods.querySelectorAll<HTMLInputElement>("[data-method]");
const mcp = methods.querySelector<HTMLInputElement>('[data-method="mcp"]')!;

function activeGuide() {
  return document.querySelector<HTMLElement>(
    ".integration-panel:not([hidden])",
  )!;
}

function selected(name: string) {
  return document.querySelector<HTMLButtonElement>(
    `[data-${name}][aria-selected="true"]`,
  )!;
}

function selectTab(tab: HTMLButtonElement) {
  tab
    .closest('[role="tablist"]')!
    .querySelectorAll<HTMLButtonElement>('[role="tab"]')
    .forEach((item) => {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      document.getElementById(item.getAttribute("aria-controls")!)!.hidden =
        !active;
    });
}

function showInstaller(tab: HTMLButtonElement) {
  selectTab(tab);
  const method = tab.dataset.deployInstall ?? tab.dataset.install;
  const runtime = tab
    .closest(".install-options")!
    .querySelector<HTMLElement>(".runtime")!;
  runtime.dataset.node ??= runtime.textContent!;
  runtime.hidden = method === "bun";
  runtime.textContent =
    method === "standalone" ? "无需安装 Node.js 或 Bun" : runtime.dataset.node;
}

function setInstall(tab: HTMLButtonElement) {
  showInstaller(tab);
  const method = tab.dataset.install;
  install.querySelector(".step-title")!.textContent =
    method === "npx" ? "试用并登录 CLI" : "安装并登录 CLI";
  installNote.textContent =
    method === "npx"
      ? "仅临时运行 CLI。接入本地 Agent 时，请确保能从 PATH 找到 zentao 命令。"
      : method === "standalone"
        ? "登录和查询需要能访问你的禅道站点。升级时下载新包，替换可执行文件即可。"
        : picker.value === "cli"
          ? "在终端依次运行。浏览器登录后，查询产品列表验证连接。"
          : agentNote;
  const executable = method === "npx" ? "npx zentao-cli" : "zentao";
  for (const command of document.querySelectorAll<HTMLElement>(
    "[data-cli-command]",
  )) {
    // Only the leading text changes. Keep grouped arguments intact on narrow screens.
    const prefix = command.firstChild!;
    prefix.textContent = prefix.textContent!.replace(
      /^(?:npx zentao-cli|zentao)(?= )/,
      executable,
    );
  }
}

function setPrompt() {
  const demo = selected("demo").dataset.demo!;
  document.getElementById("guide-prompt")!.textContent =
    (activeGuide().dataset.verify ?? "") +
    document.getElementById(`prompt-${demo}`)!.textContent;
}

function setDemo(tab: HTMLButtonElement) {
  clearPreview();
  const { open } = document.querySelector<HTMLDetailsElement>(
    ".demo-panel:not([hidden]) details",
  )!;
  selectTab(tab);
  // Keep the command visible while comparing different queries.
  const panel = document.getElementById(tab.getAttribute("aria-controls")!)!;
  panel.querySelector("details")!.open = open;
  setPrompt();
}

function setMethod(panel: HTMLElement, useMcp: boolean) {
  const recipes = panel.querySelectorAll<HTMLElement>("[data-kind]");
  methods.hidden = recipes.length < 2;
  const method = useMcp ? "mcp" : recipes[0]?.dataset.kind;
  install.hidden = method === "connector";
  for (const choice of choices) {
    const recipe = panel.querySelector<HTMLElement>(
      `[data-kind="${choice.dataset.method}"]`,
    );
    choice.parentElement!.hidden = !recipe;
    choice.checked = !!recipe && choice.dataset.method === method;
    if (recipe) {
      choice.setAttribute("aria-controls", recipe.id);
      recipe.hidden = !choice.checked;
    } else {
      choice.removeAttribute("aria-controls");
    }
  }
}

function setGuide(tab: HTMLButtonElement, useMcp = false) {
  selectTab(tab);
  const cli = tab.dataset.guide === "cli";
  picker.value = tab.dataset.guide!;
  document.getElementById("guide-label")!.textContent = cli
    ? "安装 CLI"
    : "接入你的 Agent";
  document.getElementById("try")!.hidden = cli;
  document
    .getElementById("guide-title")!
    .replaceChildren(tab.querySelector(".client-name")!.cloneNode(true));
  const panel = document.getElementById(tab.getAttribute("aria-controls")!)!;
  setMethod(panel, useMcp);
  setPrompt();

  // Place the current client's references after the shared final step.
  const docs = panel.querySelector(".guide-docs")!;
  document
    .getElementById("client-docs")!
    .replaceChildren(...docs.cloneNode(true).childNodes);
  document.getElementById("tab-npx")!.hidden = !cli;
  const installTab = selected("install");
  setInstall(
    !cli && installTab.dataset.install === "npx"
      ? document.querySelector<HTMLButtonElement>("#tab-npm")!
      : installTab,
  );
}

// Only copy the current guide's settings, never unrelated location parameters.
function guideUrl(deploy = false) {
  const url = new URL(location.href);
  url.search = "";
  if (deploy) {
    url.hash = "deploy";
    const method = selected("deploy-install").dataset.deployInstall!;
    if (method !== "npm") url.searchParams.set("deploy", method);
    return url;
  }
  if (picker.value === "cli") {
    url.hash = "start";
  } else {
    url.hash = "agents";
    url.searchParams.set("agent", picker.value);
    if (!methods.hidden && mcp.checked) url.searchParams.set("method", "mcp");
    const demo = selected("demo").dataset.demo!;
    if (demo !== "task") url.searchParams.set("demo", demo);
  }
  const installMethod = selected("install").dataset.install!;
  if (!install.hidden && installMethod !== "npm")
    url.searchParams.set("install", installMethod);
  return url;
}

function updateAddress(section: "guide" | "deploy" | "demo" = "guide") {
  if (location.protocol === "file:") return;
  const url = new URL(location.href);
  const settings = guideUrl(section === "deploy");
  if (section !== "demo") url.hash = settings.hash;
  for (const key of ["agent", "method", "demo", "install", "deploy"])
    url.searchParams.delete(key);
  for (const [key, value] of settings.searchParams) {
    if (section !== "demo" || key !== "agent" || value !== "claude-code")
      url.searchParams.set(key, value);
  }
  history.replaceState(history.state, "", url);
}

function applyRoute(initial: boolean) {
  const query = new URLSearchParams(location.search);
  if (location.hash === "#deploy") {
    const method = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-deploy-install]"),
    ).find((tab) => tab.dataset.deployInstall === query.get("deploy"));
    if (method) showInstaller(method);
    if (!initial) return updateAddress("deploy");
  }
  if (initial) {
    const demo = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-demo]"),
    ).find((tab) => tab.dataset.demo === query.get("demo"));
    setDemo(demo ?? selected("demo"));
  }
  const cli = location.hash === "#start";
  if (cli) {
    setGuide(document.querySelector<HTMLButtonElement>("#guide-tab-cli")!);
    install.open = true;
  } else if (initial || location.hash === "#agents") {
    const agent = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-guide]"),
    ).find(
      (tab) =>
        tab.dataset.guide !== "cli" && tab.dataset.guide === query.get("agent"),
    );
    // Returning from the server guide should keep the chosen client and method.
    if (initial || agent || picker.value === "cli")
      setGuide(
        agent ?? document.querySelector<HTMLButtonElement>("[data-guide]")!,
        query.get("method") === "mcp",
      );
  } else {
    return;
  }
  const method = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-install]"),
  ).find((tab) => !tab.hidden && tab.dataset.install === query.get("install"));
  if (method) setInstall(method);
  if (!initial) updateAddress();
}

function activate(tab: HTMLButtonElement) {
  if (tab.dataset.guide) {
    if (tab.dataset.guide === picker.value) return;
    setGuide(tab);
    updateAddress();
  } else if (tab.dataset.demo) {
    setDemo(tab);
    if (picker.value !== "cli" && location.hash !== "#deploy")
      updateAddress("demo");
  } else if (tab.dataset.install) {
    setInstall(tab);
    updateAddress();
  } else if (tab.dataset.deployInstall) {
    showInstaller(tab);
    updateAddress("deploy");
  } else if (tab.dataset.format) {
    selectTab(tab);
    const output = document.getElementById("output-command")!;
    output.textContent = output.textContent!.replace(
      /--format=\w+/,
      `--format=${tab.dataset.format}`,
    );
  }
}

for (const group of document.querySelectorAll('[role="tablist"]')) {
  const tabs = Array.from(
    group.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  );
  const vertical = group.getAttribute("aria-orientation") === "vertical";
  for (const tab of tabs) {
    tab.addEventListener("click", () => activate(tab));
    tab.addEventListener("keydown", (event) => {
      const visible = tabs.filter((item) => !item.hidden);
      const index = visible.indexOf(tab);
      let next: number;
      if (event.key === (vertical ? "ArrowDown" : "ArrowRight"))
        next = (index + 1) % visible.length;
      else if (event.key === (vertical ? "ArrowUp" : "ArrowLeft"))
        next = (index + visible.length - 1) % visible.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = visible.length - 1;
      else return;
      event.preventDefault();
      visible[next]!.focus();
      activate(visible[next]!);
    });
  }
}
document
  .querySelector<HTMLAnchorElement>('.hero-actions a[href="#start"]')!
  .addEventListener("click", () => {
    install.open = true;
  });
picker.addEventListener("change", () => {
  setGuide(
    document.querySelector<HTMLButtonElement>(`#guide-tab-${picker.value}`)!,
  );
  updateAddress();
});
methods.addEventListener("change", () => {
  setMethod(activeGuide(), mcp.checked);
  updateAddress();
});
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-copy-target]",
)) {
  button.addEventListener("click", () => {
    const target = document.getElementById(button.dataset.copyTarget!)!;
    const multiline = button.hasAttribute("data-copy-multiline");
    void copyCommand(target.textContent!, button, {
      multiline,
      message:
        button.dataset.copyMessage ?? (multiline ? "配置已复制" : "命令已复制"),
    });
  });
}
share.addEventListener("click", () => {
  void copyCommand(guideUrl().href, share, { message: "指南链接已复制" });
});

// Update the sticky header only when a section crosses its edge.
const header = document.querySelector<HTMLElement>(".header")!;
const rootMargin = `-${header.offsetHeight + 4}px 0px 0px`;
// Let the sky show through only while the entire header is still over it.
new IntersectionObserver(
  ([entry]) =>
    header.classList.toggle("at-top", entry!.intersectionRatio >= 0.99),
  { threshold: 0.99 },
).observe(document.querySelector(".sky-top")!);
const sections = Array.from(document.querySelectorAll("main > section"));
const visible = new Set<Element>();
const navigation = document.querySelectorAll<HTMLAnchorElement>(
  "#navigation a[href^='#']",
);
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    const current = sections.find((section) => visible.has(section));
    const hero = current?.classList.contains("hero") ?? false;
    header.classList.toggle("over-hero", hero);
    const section = hero ? "#agents" : current?.id && `#${current.id}`;
    for (const link of navigation) {
      if (link.hash === section) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  },
  { rootMargin },
);
sections.forEach((section) => observer.observe(section));
const lake = setupLake(document.querySelector<HTMLElement>(".lake-scene")!, {
  rootMargin,
});
const clearPreview = setupTaskDemo(
  document.getElementById("panel-task")!,
  lake,
);
applyRoute(true);
window.addEventListener("hashchange", () => applyRoute(false));
