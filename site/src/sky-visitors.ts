const regular = ["balloon", "kite", "whale", "glider"];

export function pickVisitor(previous: string | undefined, roll: number) {
  const rare = previous === "saucer" ? 0 : 0.02;
  if (roll < rare) return "saucer";
  const choices = regular.filter((name) => name !== previous);
  return choices[Math.floor(((roll - rare) * choices.length) / (1 - rare))]!;
}

// Keep the remaining time while the page is hidden or the visitor is busy.
// Only closing the conversation gives the same visitor a full new stay.
export function startVisits(show: (name: string) => void, random = Math.random) {
  const duration = () => 35_000 + random() * 20_000;
  let current = pickVisitor(undefined, random());
  let remaining = duration();
  let due = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  show(current);

  function schedule() {
    due = Date.now() + remaining;
    timer = setTimeout(() => {
      current = pickVisitor(current, random());
      show(current);
      remaining = duration();
      schedule();
    }, remaining);
  }

  return (running: boolean, restart = false) => {
    if (timer !== undefined && (!running || restart)) {
      clearTimeout(timer);
      timer = undefined;
      remaining = Math.max(0, due - Date.now());
    }
    if (restart) remaining = duration();
    if (running && timer === undefined) schedule();
  };
}

export function setupSkyVisitors() {
  const sky = document.querySelector<HTMLElement>(".sky-visitors")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const hover = matchMedia("(hover: hover)");
  let visitor: HTMLButtonElement;
  let visible = false;
  let room = false;
  let chatting = false;
  const rotate = startVisits((name) => {
    if (visitor) visitor.hidden = true;
    visitor = sky.querySelector<HTMLButtonElement>(`.${name}`)!;
    visitor.hidden = false;
  });

  function sync(restart = false) {
    sky.inert = chatting || !room;
    const active = !sky.inert && visible && !document.hidden;
    sky.classList.toggle("in-view", active);
    const busy =
      visitor.matches(":focus-visible, .playing") ||
      (hover.matches && visitor.matches(":hover"));
    rotate(active && !reduced.matches && !busy, restart);
  }

  const update = () => sync();
  document.addEventListener("visibilitychange", update);
  reduced.addEventListener("change", update);
  // On phones this is the actual gap between the headline and the moon.
  new ResizeObserver(([entry]) => {
    // A 44px target needs a little clearance on either side.
    room = entry!.contentRect.width >= 52;
    sync();
  }).observe(sky);
  for (const event of ["pointerenter", "pointerleave", "focusin", "focusout"])
    sky.addEventListener(event, update);
  sky.addEventListener("click", () => {
    visitor.classList.add("playing");
    sync();
  });
  function finish(event: AnimationEvent) {
    if (event.target !== visitor.firstElementChild) return;
    visitor.classList.remove("playing");
    sync();
  }
  sky.addEventListener("animationend", finish);
  sky.addEventListener("animationcancel", finish);

  return {
    setVisible(inView: boolean) {
      visible = inView;
      sync();
    },
    setChatOpen(open: boolean) {
      chatting = open;
      visitor.classList.remove("playing");
      sync(!open);
    },
  };
}
