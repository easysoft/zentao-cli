export type SearchKind = "command" | "guide" | "error" | "project";

export type SearchEntry = {
  title: string;
  heading: string;
  url: string;
  text: string;
  /** Result group. Entries without one are listed with the guides. */
  kind?: SearchKind;
  /** One-line purpose, shown instead of an excerpt and ranked above body text. */
  summary?: string;
};

export type SearchMatch = {
  entry: SearchEntry;
  score: number;
  /** The words that matched, for highlighting. They may differ from the query. */
  words: string[];
  /** Set when no entry contains every term and this one contains some of them. */
  partial?: boolean;
};

/**
 * Words people use for the same thing: everyday Chinese, the ZenTao interface
 * and the command line. One-character words only count when the rest of the
 * query is understood too, as in 提bug.
 */
const concepts = [
  ["创建", "新建", "新增", "添加", "提交", "提", "建", "create", "add", "new"],
  ["更新", "修改", "编辑", "改", "update", "edit"],
  ["删除", "移除", "删", "delete", "remove"],
  ["列表", "列出", "查询", "查看", "查", "list"],
  ["详情", "get"],
  ["关闭", "close"],
  ["解决", "修复", "resolve", "fix"],
  ["激活", "重新打开", "activate", "reopen"],
  ["开始", "启动", "start"],
  ["完成", "finish"],
  ["指派", "分配", "转交", "assign"],
  ["确认", "confirm"],
  ["评审", "审核", "review"],
  ["关联", "link"],
  ["上传", "upload"],
  ["下载", "download"],
  ["安装", "install"],
  ["升级", "upgrade"],
  ["部署", "deploy"],
  ["配置", "设置", "config"],
  ["登录", "登陆", "登入", "login"],
  ["退出登录", "登出", "注销", "logout"],
  ["账号", "帐号", "账户", "profile", "account"],
  ["密钥", "令牌", "token"],
  ["代理", "proxy"],
  ["超时", "timeout"],
  ["证书", "ssl", "tls"],
  ["权限", "permission"],
  ["错误", "报错", "出错", "失败", "error"],
  ["错误码", "错误代码"],
  ["分页", "翻页", "page"],
  ["过滤", "筛选", "filter"],
  ["排序", "sort"],
  ["补全", "completion"],
  ["技能", "skill"],
  ["更新日志", "版本记录", "changelog"],
  ["我的", "my"],
  ["缺陷", "漏洞", "bug"],
  ["任务", "task"],
  ["需求", "研发需求", "story"],
  ["用户需求", "requirement"],
  ["业务需求", "epic"],
  ["产品", "product"],
  ["项目", "project"],
  ["项目集", "program"],
  ["执行", "迭代", "冲刺", "execution", "sprint"],
  ["产品计划", "计划", "productplan", "plan"],
  ["用例", "测试用例", "testcase", "case"],
  ["测试单", "testtask"],
  ["版本", "build"],
  ["发布", "release"],
  ["附件", "文件", "file"],
  ["文档", "doc"],
  ["用户", "成员", "人员", "user"],
  ["反馈", "feedback"],
  ["工单", "ticket"],
  ["风险", "risk"],
  ["问题", "issue"],
  ["会议", "meeting"],
  ["工作流", "workflow"],
];
/** Phrasing around the actual request. */
const fillers =
  "怎么办 怎么 怎样 如何 什么 为什么 请问 我要 我想 想要 帮我 一个 一下 的 了 吗 呢".split(
    " ",
  );

const vocabulary = new Map<string, string[]>();
for (const words of concepts)
  for (const word of words)
    vocabulary.set(word, [...(vocabulary.get(word) ?? []), ...words]);
for (const word of fillers) vocabulary.set(word, []);
const longest = Math.max(...Array.from(vocabulary.keys(), (key) => key.length));
const chinese = /[\u3400-\u9fff]/;

/** Split unspaced Chinese into known words, keeping unknown text whole. */
function segment(run: string): string[] {
  const complete = (start: number): string[] | undefined => {
    if (start === run.length) return [];
    for (let size = Math.min(longest, run.length - start); size; size--) {
      const word = run.slice(start, start + size);
      const rest = vocabulary.has(word) ? complete(start + size) : undefined;
      if (rest) return [word, ...rest];
    }
  };
  const known = complete(0);
  if (known) return known;
  const words: string[] = [];
  let unknown = "";
  for (let start = 0; start < run.length; ) {
    let size = Math.min(longest, run.length - start);
    while (size > 1 && !vocabulary.has(run.slice(start, start + size))) size--;
    if (size > 1) {
      if (unknown) words.push(unknown);
      unknown = "";
      words.push(run.slice(start, start + size));
      start += size;
    } else unknown += run[start++];
  }
  if (unknown) words.push(unknown);
  return words;
}

type Word = { text: string; synonym: boolean; appears: (text: string) => boolean };
type Term = Word[];

/** Latin words match from their start, so "bug" does not find "debug". A synonym
 * must match whole: 新增 means "add" and has nothing to do with "address". */
function createWord(text: string, synonym: boolean): Word {
  const pattern = /^[a-z]/.test(text)
    ? new RegExp(
        `(?<![a-z])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${synonym ? "(?![a-z])" : ""}`,
      )
    : undefined;
  return {
    text,
    synonym,
    appears: (value) => pattern?.test(value) ?? value.includes(text),
  };
}

function parseQuery(query: string): Term[] {
  const words = query.split(" ").flatMap((part) =>
    // 创建bug and 创建 bug are the same request. Options stay in one piece.
    (part.match(/[\u3400-\u9fff]+|[^\u3400-\u9fff]+/g) ?? []).flatMap((run) =>
      chinese.test(run) ? segment(run) : [run],
    ),
  );
  const terms = words
    .filter((word) => vocabulary.get(word)?.length !== 0)
    .map((word) => [
      createWord(word, false),
      ...[...new Set(vocabulary.get(word) ?? [])]
        .filter(
          (synonym) =>
            synonym !== word && !(chinese.test(synonym) && synonym.length < 2),
        )
        .map((synonym) => createWord(synonym, true)),
    ]);
  // A query made only of fillers is still searched literally.
  return terms.length ? terms : [[createWord(query, false)]];
}

/** Command words, with plurals and hyphenated actions reduced to their parts. */
const headingWords = (heading: string) =>
  new Set(
    heading
      .split(/[^\p{L}\p{N}]+/u)
      .flatMap((word) => [word, word.replace(/s$/, "")]),
  );
const withoutProgram = (heading: string) => heading.replace(/^\S+ (?=[a-z])/, "");
const letters = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, "");

function truncate(text: string) {
  return text.length > 110 ? `${text.slice(0, 110)}…` : text;
}

/** The Markdown index starts each section with its heading. Show it only once. */
export function searchExcerpt(entry: SearchEntry, terms: string[]) {
  const heading = entry.heading.toLowerCase();
  if (entry.summary) {
    const visible = `${heading} ${entry.summary.toLowerCase()}`;
    if (terms.every((word) => visible.includes(word))) return entry.summary;
  }
  const body = entry.text.startsWith(entry.heading)
    ? entry.text.slice(entry.heading.length).trimStart()
    : entry.text;
  const term = terms.find((word) => !heading.includes(word));
  // Show the requested option without the preceding flag or a longer prefix match.
  if (entry.kind === "command" && term?.startsWith("--")) {
    const flag = body.indexOf(` ${term} `);
    if (flag >= 0) {
      const option = body
        .slice(flag + 1)
        .split(/ (?:--|-h,|最低版本：)/, 1)[0]!;
      return truncate(option);
    }
  }
  const match = term ? body.toLowerCase().indexOf(term) : 0;
  const start = Math.max(0, match - 24);
  return `${start ? "…" : ""}${truncate(body.slice(start))}`;
}

/** Normalize the large reference once, only after the first search. */
export function createDocumentSearch(entries: SearchEntry[]) {
  const index = entries.map((entry) => {
    const heading = entry.heading.toLowerCase();
    const name = entry.kind === "command" ? withoutProgram(heading) : heading;
    return {
      entry,
      heading,
      name,
      words: headingWords(name),
      size: letters(name).length || 1,
      summary: (entry.summary ?? "").toLowerCase(),
      title: entry.title.toLowerCase(),
      text: entry.text.toLowerCase(),
    };
  });
  type Indexed = (typeof index)[number];

  function scoreWord(item: Indexed, { text, synonym, appears }: Word) {
    const score = item.words.has(text)
      ? 10
      : appears(item.heading)
        ? 6
        : appears(item.summary)
          ? 4
          : appears(item.title)
            ? 2
            : synonym
              ? Number(appears(item.text))
              : Number(item.text.includes(text));
    return synonym ? score * 0.85 : score;
  }

  function match(item: Indexed, terms: Term[], phrase: string) {
    let score = 0;
    let covered = 0;
    const words: string[] = [];
    for (const term of terms) {
      let best = 0;
      let found = "";
      for (const word of term) {
        const next = scoreWord(item, word);
        if (next > best) [best, found] = [next, word.text];
        if (best === 10) break;
      }
      if (!best) continue;
      score += best;
      words.push(found);
      if (best >= 5) covered += letters(found).length;
    }
    if (!words.length) return;
    // Prefer the entry whose name is exactly the request over longer ones.
    score += 6 * Math.min(1, covered / item.size);
    if (item.name === phrase || item.title === phrase) score += 6;
    else if (item.name.includes(phrase)) score += 3;
    if (item.entry.url.startsWith("./overview.en.html")) score *= 0.5;
    return { entry: item.entry, score, words };
  }

  return (query: string): SearchMatch[] => {
    const phrase = query.trim().toLowerCase().replace(/\s+/g, " ");
    if (!phrase) return [];
    const terms = parseQuery(phrase);
    const matches: SearchMatch[] = [];
    const partial: SearchMatch[] = [];
    for (const item of index) {
      const found = match(item, terms, phrase);
      if (!found) continue;
      if (found.words.length === terms.length) matches.push(found);
      // Incidental mentions of one word would bury the useful suggestions.
      else if (found.score > 4) partial.push({ ...found, partial: true });
    }
    const results = matches.length ? matches : partial;
    return results.sort(
      (a, b) => b.words.length - a.words.length || b.score - a.score,
    );
  };
}

const groupLabels: Record<SearchKind, string> = {
  command: "命令",
  guide: "指南",
  error: "错误码",
  project: "开发与版本",
};

/** Lead with the group that holds the best match. Project notes only do so when
 * nothing else matches by name, as for 更新日志. */
export function groupMatches(matches: SearchMatch[]) {
  const groups = new Map<SearchKind, SearchMatch[]>();
  for (const match of matches) {
    const kind = match.entry.kind ?? "guide";
    groups.set(kind, [...(groups.get(kind) ?? []), match]);
  }
  const named = matches.some(
    ({ entry, score }) => entry.kind !== "project" && score > 5,
  );
  const last = (kind: SearchKind) => Number(named && kind === "project");
  return Array.from(groups, ([kind, items]) => ({
    kind,
    label: groupLabels[kind],
    items,
  })).sort((a, b) => last(a.kind) - last(b.kind));
}
