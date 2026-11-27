import { describe, expect, it } from "vitest";
import { hasMarkdownLineReference, isMarkdownFilePath, stripMarkdownLineLinksInText, stripMarkdownLineSuffix } from "./markdown-links";
import { splitTimelineMessage } from "./segment";
import { genuiSettings } from "./settings";

describe("isMarkdownFilePath", () => {
  it.each(["README.md", "./docs/guide.markdown", "/tmp/FILE.MD", "guide.md#intro", "guide.md?view=1#intro", "file:///tmp/Guide.MARKDOWN#L4"])(
    "accepts %s", (path) => expect(isMarkdownFilePath(path)).toBe(true),
  );
  it.each(["src/app.ts", "doc.mdx", "doc.md.bak", "src.ts#doc.md", "http://example.com/guide.md", "HTTPS://example.com/guide.md", "mailto:person@example.md"])(
    "rejects %s", (path) => expect(isMarkdownFilePath(path)).toBe(false),
  );
});

describe("stripMarkdownLineSuffix", () => {
  it.each([
    ["path.md:12", "path.md"],
    ["path.md:12:4", "path.md"],
    ["path.md:12-20", "path.md"],
    ["path.md:12:4-20:8", "path.md"],
    ["path.md(12)", "path.md"],
    ["path.md(12,4)", "path.md"],
    ["path.md(12-20)", "path.md"],
    ["path.md(12,4-20,8)", "path.md"],
    ["path.md#L12", "path.md"],
    ["path.md#L12C4", "path.md"],
    ["path.md#L12-L20", "path.md"],
    ["path.md#l12-20", "path.md"],
    ["file:///abs/path.md#L12", "file:///abs/path.md"],
    ["file:///abs/path.md:12", "file:///abs/path.md"],
    ["file:///abs/path.md?view=1#L12", "file:///abs/path.md?view=1"],
    ["path.md:12#overview", "path.md#overview"],
    ["path.md line 12", "path.md"],
    ["path.md lines 12-20", "path.md"],
    ['  ["My plan.MARKDOWN:12"]  ', '  ["My plan.MARKDOWN"]  '],
    ["<My plan.md#L3>", "<My plan.md>"],
    ["C:\\docs\\Guide.MD:2", "C:\\docs\\Guide.MD"],
  ])("strips a line target: %s", (target, expected) => {
    expect(stripMarkdownLineSuffix(target)).toBe(expected);
    expect(stripMarkdownLineSuffix(expected)).toBe(expected);
  });

  it.each([
    "file:///abs/path.md#heading-slug", "https://github.com/org/repo/blob/main/README.md#L12",
    "http://example.com/guide.md:12", "mailto:person@example.md#L3", "src/main.ts:1", "guide.mdx#L3",
    "guide.md#overview", "guide.md#L3-notes", "https://example.com/guide.md(8)", "guide.md:12-notes",
  ])("leaves %s alone", (target) => expect(stripMarkdownLineSuffix(target)).toBe(target));
});

describe("stripMarkdownLineLinksInText", () => {
  it.each([
    ["See [README.md:12](README.md:12).", "See [README.md](README.md)."],
    ['Read [`README.md:12`](README.md(12,4) "Help").', 'Read [`README.md`](README.md "Help").'],
    ["[guide.md#L4](guide.md)", "[guide.md](guide.md)"],
    ["[My plan.md:12](<My plan.md:12>)", "[My plan.md](<My plan.md>)"],
    ["`docs/my plan.md:2`", "`docs/my plan.md`"],
    ["[Plan](<docs/My Plan.md#L7> 'Details')", "[Plan](<docs/My Plan.md> 'Details')"],
    ['[notes](guide.md lines 12-20 "Help")', '[notes](guide.md "Help")'],
    ["[local](file:///tmp/Plan.MARKDOWN#L12C4)", "[local](file:///tmp/Plan.MARKDOWN)"],
    ["`START-HERE.md:3` and `` docs/guide.md:12-20 ``", "`START-HERE.md` and `` docs/guide.md ``"],
    ["`/abs/path/notes.md#L5` or `guide.md line 3`", "`/abs/path/notes.md` or `guide.md`"],
    ["(`./docs/my plan.md:2`) and `src/app.ts:42`", "(`./docs/my plan.md`) and `src/app.ts:42`"],
    ["START-HERE.md:3, ./docs/plan.md:10-20, /home/user/notes.markdown:5:2.", "START-HERE.md, ./docs/plan.md, /home/user/notes.markdown."],
    ["Try (~/notes.md#L4) or 'docs/guide.md(14)'.", "Try (~/notes.md) or 'docs/guide.md'."],
    ["Open file:///tmp/notes.md#l4-9 and GUIDE.MD:12:4-20:8.", "Open file:///tmp/notes.md and GUIDE.MD."],
    ["([guide](docs/(draft)/guide.md:2))", "([guide](docs/(draft)/guide.md))"],
  ])("rewrites local links: %s", (text, expected) => {
    expect(hasMarkdownLineReference(text)).toBe(true);
    expect(stripMarkdownLineLinksInText(text)).toBe(expected);
    expect(stripMarkdownLineLinksInText(expected)).toBe(expected);
  });

  it.each([
    "`grep README.md:42` or `path = README.md:42` or `./tool docs/guide.md:3`",
    "[README.md:12](https://github.com/org/repo/blob/main/README.md#L12)",
    "[Source](src/app.ts:42 \"README.md:12\") and [contact](mailto:someone@example.md#L12)",
    "https://example.com/README.md#L12 http://example.com/x@site/notes.md:7 https://example.com/notes.md(12)",
    "https://example.com/?next=draft.md:3&view=plain mailto:person@example.md#L3 someone@example.md:12",
    "ftp://example.com/f(guide.md:12) https://example.com/a(note.md:12)",
    "[overview](guide.md#intro) `guide.md#L4-notes` guide.md#intro guide.md#L4-notes guide.md:12-oops",
    "![a README.md:12 example](sample.png) and src/app.ts:3",
  ])("leaves other text alone: %s", (text) => {
    expect(hasMarkdownLineReference(text)).toBe(false);
    expect(stripMarkdownLineLinksInText(text)).toBe(text);
  });

  it("leaves long non-path tokens alone in prose with a Markdown heading reference", () => {
    const text = `See guide.md#overview.\n\n${"~".repeat(100_000)} end`;
    expect(stripMarkdownLineLinksInText(text)).toBe(text);
  });

  it("does not touch fences, even with shorter or different markers inside", () => {
    const fence = "  ````md\r\nREADME.md:12\r\n```\r\n`guide.md:4`\r\n~~~\r\n  `````\r\n";
    const tilde = "~~~md\n[notes](notes.md:32)\n~~\n/home/foo.md:5\n~~~\n";
    const text = `guide.md:1\n${fence}${tilde}Read guide.md:2.\n`;
    expect(stripMarkdownLineLinksInText(text)).toBe(`guide.md\n${fence}${tilde}Read guide.md.\n`);
    expect(hasMarkdownLineReference(fence + tilde)).toBe(false);
  });

  it.each([
    "> ```md\n> guide.md:2\n> ```",
    "> ~~~md\n> guide.md:2\n> ~~~",
    "> ```md\n> guide.md:2",
    "- ```md\n  guide.md:2\n  ```",
    "1. ~~~md\n   guide.md:2",
  ])("preserves fences inside a quote or list: %s", (fence) => {
    expect(stripMarkdownLineLinksInText(`${fence}\n\nAfter: guide.md:3`)).toBe(`${fence}\n\nAfter: guide.md`);
  });

  it("rewrites a triple-backtick inline span, not a fence", () => {
    expect(stripMarkdownLineLinksInText("```guide.md:3```\n\nThen guide.md:4.")).toBe("```guide.md```\n\nThen guide.md.");
  });

  it.each(["```", "~~~~"])("leaves an unclosed %s fence alone during streaming", (marker) => {
    const fence = `${marker}md\n[README.md:12](README.md:12)\n\`notes.md:2`;
    expect(stripMarkdownLineLinksInText(`start.md:3\n${fence}`)).toBe(`start.md\n${fence}`);
    expect(hasMarkdownLineReference(fence)).toBe(false);
  });
});

describe("Markdown Preview setting", () => {
  it("keeps line jumps by default and accepts an explicit opt-in", () => {
    expect(genuiSettings.schema.parse({}).stripMarkdownLineLinks).toBe(false);
    expect(genuiSettings.schema.parse({ stripMarkdownLineLinks: true }).stripMarkdownLineLinks).toBe(true);
  });
});

describe("Markdown links in timeline projection", () => {
  it.each([
    "An ordinary message about README.md.",
    "```ts\nconst file = 'README.md:12';\n```",
    "See [the source](https://example.com/README.md#L12).",
    "See [Overview](README.md#overview).",
  ])("leaves messages without local Markdown line links native: %s", (text) => {
    expect(splitTimelineMessage(text, "complete")).toBeUndefined();
  });

  it("projects a plain message with its original text, independently of settings", () => {
    const text = "Read [README.md:12](README.md:12).";
    expect(splitTimelineMessage(text, "complete")).toEqual({
      items: [{ type: "plugin", kind: "genui-text", version: 1, data: { text, phase: "complete" } }],
    });
  });

  it("keeps prose and ui/app blocks in their existing order", () => {
    const text = "See docs/guide.md:7.\n```ui\nFile(\"docs/guide.md\", 7)\n```\nNext.\n```app\n<title>Demo</title>";
    expect(splitTimelineMessage(text, "streaming", "message")?.items).toMatchObject([
      { kind: "genui-text", data: { text: "See docs/guide.md:7.", phase: "streaming" } },
      { kind: "genui-block", data: { language: "ui", code: 'File("docs/guide.md", 7)', complete: true, fenceIndex: 0, messageId: "message" } },
      { kind: "genui-text", data: { text: "Next.", phase: "streaming" } },
      { kind: "genui-block", data: { language: "app", code: "<title>Demo</title>", complete: false, fenceIndex: 1, messageId: "message" } },
    ]);
  });
});
