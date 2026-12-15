export type SearchEntry = {
  title: string;
  heading: string;
  url: string;
  text: string;
};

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
