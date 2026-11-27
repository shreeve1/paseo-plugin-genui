const MARKDOWN_EXTENSION = /\.(?:markdown|md)$/i;
const COLON_LINE = /:\d+(?::\d+)?(?:-\d+(?::\d+)?)?/;
const PAREN_LINE = /\(\d+(?:,\d+)?(?:-\d+(?:,\d+)?)?\)/;
const WORD_LINE = /[ \t]+lines?[ \t]+\d+(?:-\d+)?/;
const HASH_LINE = /#l\d+(?:c\d+)?(?:-l?\d+(?:c\d+)?)?/;
const PATH_LINE_END = new RegExp(`(?:${COLON_LINE.source}|${PAREN_LINE.source}|${WORD_LINE.source})$`, "i");
const HASH_LINE_END = new RegExp(`^${HASH_LINE.source}$`, "i");

function isLocalPath(path: string): boolean {
  if (/^(?:file:\/\/|[a-z]:[\\/])/i.test(path)) return true;
  return !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(path) && (!path.includes("@") || /[\\/]/.test(path));
}

export function isMarkdownFilePath(filePath: string): boolean {
  const path = filePath.trim().split(/[?#]/, 1)[0];
  return isLocalPath(path) && MARKDOWN_EXTENSION.test(path);
}

const WRAPPERS = new Map([["<", ">"], ["[", "]"], ["(", ")"], ['"', '"'], ["'", "'"], ["`", "`"]]);

export function stripMarkdownLineSuffix(target: string): string {
  const value = target.trim();
  if (!value) return target;
  let pathStart = 0;
  let pathEnd = value.length;
  while (pathEnd - pathStart >= 2 && WRAPPERS.get(value[pathStart]) === value[pathEnd - 1]) {
    pathStart++;
    pathEnd--;
  }

  const inner = value.slice(pathStart, pathEnd);
  const pathTarget = inner.trim();
  const hashAt = pathTarget.indexOf("#");
  const beforeHash = hashAt === -1 ? pathTarget : pathTarget.slice(0, hashAt);
  const hash = hashAt === -1 ? "" : pathTarget.slice(hashAt);
  const queryAt = beforeHash.indexOf("?");
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const query = queryAt === -1 ? "" : beforeHash.slice(queryAt);
  const base = path.replace(PATH_LINE_END, "");
  if (!isMarkdownFilePath(base)) return target;

  const stripped = base + query + (HASH_LINE_END.test(hash) ? "" : hash);
  if (stripped === pathTarget) return target;
  const from = target.indexOf(value) + pathStart + inner.indexOf(pathTarget);
  return target.slice(0, from) + stripped + target.slice(from + pathTarget.length);
}

const CODE_SPAN = /(?<!`)(?<ticks>`+)(?!`)(?<body>[\s\S]*?)(?<!`)\k<ticks>(?!`)/;
const LABEL = /(?:\\.|[^\[\]\\]|\[(?:\\.|[^\[\]\\])*\])*/;
const DESTINATION = /<(?:\\.|[^<>\\\r\n])*>|(?:\\.|[^\s<>()\\]|\((?:\\.|[^()\\\r\n])*\))+/;
const TITLE = /(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\))/;
const BARE_PATH = String.raw`(?<![\p{L}\p{N}_~@:/\\.%+?=#-])(?:file:\/\/|[a-z]:[\\/])?[\p{L}\p{N}_~./\\%+-]*\.(?:markdown|md)`;
const BARE_END = String.raw`(?=$|[\s,!?;)\]}>'"*\x60]|\.(?![\p{L}\p{N}_./-]))`;
const BARE_SUFFIX = `(?:(?:${COLON_LINE.source}|${PAREN_LINE.source})(?:${HASH_LINE.source})?|${HASH_LINE.source})`;
const WEB_URL = /(?<![a-z\d.+-])(?:(?!file:\/\/)[a-z][a-z\d+.-]*:\/\/|mailto:|www\.)[^\s<>`]+/;
const PROSE_TOKEN = new RegExp([
  CODE_SPAN.source,
  `(?<link>!?\\[(?<label>${LABEL.source})\\]\\((?<before>\\s*)(?<target>(?:${DESTINATION.source})(?:${WORD_LINE.source})?)(?<after>(?:\\s+${TITLE.source})?\\s*)\\))`,
  WEB_URL.source,
  `(?<bare>${BARE_PATH}${BARE_SUFFIX}${BARE_END})`,
].join("|"), "giu");
const MAY_HAVE_LINE_REFERENCE = /\.(?:markdown|md)(?:[:(#?]|[ \t]+lines?[ \t])/i;

function stripInlinePath(value: string, authoredLabel = false): string {
  const path = value.trim().split(/[?#]/, 1)[0].replace(PATH_LINE_END, "");
  if (/[`<>"'=\[\]\r\n]/.test(path)) return value;
  const lastSeparator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const proseLikePrefix = lastSeparator === -1 ? path : path.slice(0, lastSeparator);
  if (!authoredLabel && /\s/.test(proseLikePrefix)) return value;
  return stripMarkdownLineSuffix(value);
}

function stripProse(text: string): string {
  let output = "";
  let cursor = 0;
  for (const match of text.matchAll(PROSE_TOKEN)) {
    const { ticks, body, link, label, before, target, after, bare } = match.groups ?? {};
    let replacement = match[0];
    if (ticks) {
      replacement = ticks + stripInlinePath(body) + ticks;
    } else if (link && !link.startsWith("!")) {
      const stripped = stripMarkdownLineSuffix(target);
      if (stripped !== target || isMarkdownFilePath(target.replace(/^<|>$/g, ""))) {
        const pathLabel = /^(\s*)(`+)([\s\S]+?)\2(\s*)$/.exec(label);
        const shown = pathLabel
          ? pathLabel[1] + pathLabel[2] + stripInlinePath(pathLabel[3], true) + pathLabel[2] + pathLabel[4]
          : stripInlinePath(label, true);
        replacement = `[${shown}](${before}${stripped}${after})`;
      }
    } else if (bare) {
      replacement = stripMarkdownLineSuffix(bare);
    }
    output += text.slice(cursor, match.index) + replacement;
    cursor = match.index + match[0].length;
  }
  return output + text.slice(cursor);
}

const QUOTE_PREFIX = /^ {0,3}>[ \t]?/;
const LIST_PREFIX = /^ {0,3}(?:[-+*]|\d{1,9}[.)]) {1,4}/;
const FENCE_OPEN = /^ {0,3}(?:(`{3,})([^`\r\n]*)|(~{3,})(.*))$/;

function quoteContent(line: string, depth = Infinity): { text: string; depth: number } {
  let count = 0;
  for (; count < depth; count++) {
    const prefix = QUOTE_PREFIX.exec(line)?.[0];
    if (!prefix) break;
    line = line.slice(prefix.length);
  }
  return { text: line, depth: count };
}

export function stripMarkdownLineLinksInText(text: string): string {
  if (!MAY_HAVE_LINE_REFERENCE.test(text)) return text;
  const lines = text.split("\n");
  const output: string[] = [];
  let cursor = 0;
  for (let index = 0; index < lines.length; index++) {
    const opener = quoteContent(lines[index]);
    const listIndent = LIST_PREFIX.exec(opener.text)?.[0].length ?? 0;
    const open = FENCE_OPEN.exec(opener.text.slice(listIndent).trimEnd());
    const marker = open?.[1] ?? open?.[3];
    if (!marker) continue;

    const indent = " ".repeat(listIndent);
    let end = index + 1;
    for (; end < lines.length; end++) {
      const line = quoteContent(lines[end], opener.depth);
      if (line.depth < opener.depth) break;
      if (line.text.trim() && !line.text.startsWith(indent)) break;
      const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line.text.slice(listIndent))?.[1];
      if (closing?.startsWith(marker)) {
        end++;
        break;
      }
    }
    if (cursor < index) output.push(stripProse(lines.slice(cursor, index).join("\n")));
    output.push(lines.slice(index, end).join("\n"));
    cursor = end;
    index = end - 1;
  }
  if (cursor < lines.length) output.push(stripProse(lines.slice(cursor).join("\n")));
  return output.join("\n");
}

export function hasMarkdownLineReference(text: string): boolean {
  return stripMarkdownLineLinksInText(text) !== text;
}
