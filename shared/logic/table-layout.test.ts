import { describe, expect, it } from "vitest";
import { AGENT_INSTRUCTIONS, UI_REFERENCE } from "../instructions";
import {
  cellDisplayLength,
  computeTableLayoutPlan,
  normalizeTableRow,
  resolveTableLayout,
} from "./table-layout";
import type { UiNode, Value } from "../core/types";

function badgeNode(label: string): UiNode {
  return { kind: "node", type: "Badge", key: "b", props: { text: label, tone: "good" } };
}

describe("table-layout", () => {
  it("gives short label columns less width than multi-sentence columns and fits inside desktop cards", () => {
    const columns = ["Ticket", "Current problem", "Proposed time"];
    const rows: Value[][] = [
      [
        "#71443 · Casa Bruno",
        "Phishing senders were blocked. Still need to check for new deliveries and confirm whether anyone clicked a link or entered a password.",
        "Fri Nov 27, 10:15–10:45 a.m. · Internal follow-up; Exchange sign-in needed.",
      ],
      [
        "#71502 · Leader Capital",
        "Unauthorized international calls used Candy's 3CX extension. Calling remains blocked; Candy hasn't given a time for the password reset and sign-in test.",
        "Mon Nov 30, 10:30–11 a.m. · Offer if Candy hasn't replied; book when she confirms.",
      ],
      [
        "#70921 · Hollywood Theatre",
        "Guest Wi-Fi and payment network cutover is already agreed. Verify guest isolation, map the register/card-reader pairs, and prepare the test checklist.",
        "Mon Nov 30, 9:45–10:15 a.m. · Prep only. Keep the agreed Tue Dec 1, 3 p.m. cutover; Halo already shows a 2:30–4 p.m. block.",
      ],
    ];

    const plan = computeTableLayoutPlan(columns, rows, false);
    const resolved = resolveTableLayout(plan, 900);

    expect(resolved.needsHorizontalScroll).toBe(false);
    expect(resolved.tableWidth).toBe(900);
    expect(resolved.columnWidths).not.toBeNull();
    const [ticketW = 0, problemW = 0, timeW = 0] = resolved.columnWidths ?? [];
    expect(ticketW + problemW + timeW).toBe(900);
    expect(ticketW).toBeLessThan(problemW);
    expect(ticketW).toBeLessThan(timeW);
    expect(problemW).toBeGreaterThan(timeW);
    expect(plan.columns[1]?.longText).toBe(true);
    expect(plan.columns[0]?.longText).toBe(false);
  });

  it("enables horizontal scroll only when minimum readable widths exceed the container", () => {
    const columns = ["Ticket", "Current problem", "Proposed time"];
    const rows: Value[][] = [
      [
        "#71443 · Casa Bruno",
        "Phishing senders were blocked. Still need to check for new deliveries and confirm whether anyone clicked a link or entered a password.",
        "Fri Nov 27, 10:15–10:45 a.m. · Internal follow-up; Exchange sign-in needed.",
      ],
    ];

    const compactPlan = computeTableLayoutPlan(columns, rows, true);
    const mobile = resolveTableLayout(compactPlan, 340);

    expect(mobile.needsHorizontalScroll).toBe(true);
    expect(mobile.tableWidth).toBeGreaterThan(340);
    expect((mobile.columnWidths ?? []).reduce((a, b) => a + b, 0)).toBe(mobile.tableWidth);
  });

  it("handles Badge and object rows and falls back cleanly before layout measurement", () => {
    const columns = ["Option", "Cost", "Cold start", "Notes"];
    const rawRows: Value[] = [
      { Option: "Workers", Cost: "$5/mo", "Cold start": badgeNode("~0 ms"), Notes: "One deploy for assets and API" },
      { Option: "Pages", Cost: "Free", "Cold start": badgeNode("n/a"), Notes: "Static only" },
    ];
    const normalized = rawRows.map((row) => normalizeTableRow(row, columns));
    const plan = computeTableLayoutPlan(columns, normalized, false);

    expect(cellDisplayLength(badgeNode("~0 ms"))).toBe(9);
    expect(resolveTableLayout(plan, 0)).toEqual({
      columnWidths: null,
      tableWidth: null,
      needsHorizontalScroll: false,
    });

    const desktop = resolveTableLayout(plan, 800);
    const widths = desktop.columnWidths ?? [];
    expect(desktop.needsHorizontalScroll).toBe(false);
    expect(widths[3] ?? 0).toBeGreaterThan(widths[1] ?? 0);
    expect(widths.reduce((a, b) => a + b, 0)).toBe(800);
  });

  it("includes table compactness guidance in genui reference and agent instructions", () => {
    expect(UI_REFERENCE).toContain("use List or Details for multi-sentence items");
    expect(AGENT_INSTRUCTIONS).toContain("use List({title, detail, value}) or stacked Details");
  });
});
