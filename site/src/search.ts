export type SearchEntry = {
  title: string;
  heading: string;
  url: string;
  text: string;
};

function truncate(text: string) {
  return text.length > 110 ? `${text.slice(0, 110)}…` : text;
}

/** The Markdown index starts each section with its heading. Show it only once. */
export function searchExcerpt(entry: SearchEntry, terms: string[]) {
  const body = entry.text.startsWith(entry.heading)
    ? entry.text.slice(entry.heading.length).trimStart()
    : entry.text;
  const heading = entry.heading.toLowerCase();
  const term = terms.find((word) => !heading.includes(word));
  const command = entry.url.startsWith("./command-explorer.html#");
  // Show the requested option without the preceding flag or a longer prefix match.
  if (command && term?.startsWith("--")) {
    const flag = body.indexOf(` ${term} `);
    if (flag >= 0) {
      const option = body
        .slice(flag + 1)
        .split(/ (?:--|-h,|最低版本：)/, 1)[0]!;
      return truncate(option);
    }
  }
  // For a command name, prefer the CLI's summary over its repeated signature.
  if (command && !term) {
    const summary = body.match(
      /^Usage: .*? \[options\](?: \[[^\]]+\])* (.+?)(?=（最低版本：| (?:Options|Arguments|Commands): |$)/,
    );
    if (summary) return truncate(summary[1]!);
  }
  const match = term ? body.toLowerCase().indexOf(term) : 0;
  const start = Math.max(0, match - 24);
  return `${start ? "…" : ""}${truncate(body.slice(start))}`;
}

/** Normalize the large reference once, only after the first search. */
export function createDocumentSearch(entries: SearchEntry[]) {
  const index = entries.map((entry) => ({
    entry,
    heading: entry.heading.toLowerCase(),
    title: entry.title.toLowerCase(),
    text: entry.text.toLowerCase(),
  }));

  return (query: string) => {
    const phrase = query.trim().toLowerCase();
    if (!phrase) return [];
    const terms = phrase.split(/\s+/);
    const matches = [];
    for (const { entry, heading, title, text } of index) {
      if (
        !terms.every(
          (term) =>
            heading.includes(term) ||
            title.includes(term) ||
            text.includes(term),
        )
      )
        continue;
      // "bug list" should rank the command above examples that happen to use it.
      const score =
        (heading === phrase ? 12 : heading.endsWith(" " + phrase) ? 8 : 0) +
        (title === phrase ? 6 : 0) -
        (entry.url.startsWith("./overview.en.html") ? 1 : 0) +
        terms.reduce(
          (sum, term) =>
            sum + (heading.includes(term) ? 4 : title.includes(term) ? 1 : 0),
          0,
        );
      matches.push({ entry, score });
    }
    return matches.sort((a, b) => b.score - a.score);
  };
}
