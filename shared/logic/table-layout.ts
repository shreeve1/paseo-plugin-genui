// Proportional column sizing for Table: keeps short label columns compact,
// gives longer text columns room to wrap cleanly inside the card width, and
// only triggers horizontal scroll when the minimum readable column widths
// exceed the available card width.
import type { Value } from "../core/types";
import { asRecord, isNode, text } from "./values";

export interface TableColumnMetric {
  readonly weight: number;
  readonly minWidth: number;
  /** True when at least one cell in this column has multi-sentence/long text. */
  readonly longText: boolean;
}

export interface TableLayoutPlan {
  readonly columns: readonly TableColumnMetric[];
  readonly totalMinWidth: number;
  readonly totalWeight: number;
}

export interface ResolvedTableLayout {
  /** Pixel width for each column when measured, or null when using flex fallback. */
  readonly columnWidths: readonly number[] | null;
  readonly tableWidth: number | null;
  readonly needsHorizontalScroll: boolean;
}

const CHAR_PX = 6.8;
const CELL_PAD_PX = 24;
const LONG_TEXT_THRESHOLD = 60;

/** Approximate display length of a cell (scalars or common inline components). */
export function cellDisplayLength(cell: Value | undefined): number {
  if (cell === undefined || cell === null) return 0;
  if (isNode(cell)) {
    switch (cell.type) {
      case "Badge":
        return text(cell.props.text).length + 4;
      case "Button":
        return text(cell.props.label).length + 4;
      case "Text":
        return text(cell.props.text).length;
      case "File": {
        const path = text(cell.props.path);
        const base = path.split("/").pop() ?? path;
        return base.length + 2;
      }
      case "Sparkline":
        return 14;
      case "Progress":
        return 18;
      case "Icon":
        return 4;
      default:
        return 14;
    }
  }
  return text(cell).trim().length;
}

/** Extracts cell values for one table row in column order. */
export function normalizeTableRow(row: Value, columns: readonly string[]): readonly (Value | undefined)[] {
  if (Array.isArray(row)) return row;
  const rec = asRecord(row);
  if (rec) return columns.map((col) => rec[col] ?? null);
  return [row];
}

function percentile80(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(0.8 * (sorted.length - 1)));
  return sorted[idx] ?? 0;
}

/** Computes content-based weights and minimum readable widths for each column. */
export function computeTableLayoutPlan(
  columns: readonly string[],
  normalizedRows: readonly (readonly (Value | undefined)[])[],
  compact: boolean,
): TableLayoutPlan {
  const minFloor = compact ? 68 : 76;
  const shortCap = compact ? 130 : 170;
  const longCap = compact ? 180 : 210;

  const metrics: TableColumnMetric[] = columns.map((header, cIdx) => {
    const lengths = normalizedRows.map((cells) => cellDisplayLength(cells[cIdx]));
    const p80 = percentile80(lengths);
    const maxLen = lengths.reduce((acc, n) => Math.max(acc, n), 0);
    const effective = Math.max(header.trim().length, Math.min(maxLen, p80));
    const longText = effective >= LONG_TEXT_THRESHOLD || maxLen >= LONG_TEXT_THRESHOLD * 1.5;

    // Sublinear weight: short ID/status columns stay tight while long text
    // columns get ~2-3x more width without starving narrow neighbors.
    const weight = Math.pow(Math.max(4, Math.min(240, effective)), 0.65);

    const minCap = effective >= LONG_TEXT_THRESHOLD ? longCap : shortCap;
    const est = Math.round(Math.max(header.trim().length, Math.min(effective, 30)) * CHAR_PX + CELL_PAD_PX);
    const minWidth = Math.max(minFloor, Math.min(minCap, est));

    return { weight, minWidth, longText };
  });

  const totalMinWidth = metrics.reduce((sum, col) => sum + col.minWidth, 0);
  const totalWeight = metrics.reduce((sum, col) => sum + col.weight, 0);
  return { columns: metrics, totalMinWidth, totalWeight };
}

/**
 * Resolves exact pixel widths for a measured container width via water-filling:
 * every column gets at least its `minWidth`, and remaining width is split in
 * proportion to `weight`. When `containerWidth` is not yet known (<= 0), returns
 * `columnWidths: null` so the renderer can use proportional flex until layout fires.
 */
export function resolveTableLayout(plan: TableLayoutPlan, containerWidth: number): ResolvedTableLayout {
  const count = plan.columns.length;
  if (count === 0) {
    return { columnWidths: [], tableWidth: containerWidth > 0 ? containerWidth : null, needsHorizontalScroll: false };
  }
  if (!(containerWidth > 0)) {
    return { columnWidths: null, tableWidth: null, needsHorizontalScroll: false };
  }

  const needsHorizontalScroll = plan.totalMinWidth > containerWidth + 1;
  const tableWidth = Math.max(containerWidth, plan.totalMinWidth);

  const widths = new Array<number>(count).fill(0);
  const remaining = new Set<number>(plan.columns.map((_, idx) => idx));
  let available = tableWidth;

  while (remaining.size > 0) {
    let remWeight = 0;
    for (const idx of remaining) {
      const col = plan.columns[idx];
      if (col) remWeight += col.weight;
    }
    if (!(remWeight > 0)) {
      const equal = available / remaining.size;
      for (const idx of remaining) widths[idx] = equal;
      break;
    }

    let locked = false;
    for (const idx of [...remaining]) {
      const col = plan.columns[idx];
      if (!col) {
        remaining.delete(idx);
        continue;
      }
      const share = (available * col.weight) / remWeight;
      if (share < col.minWidth) {
        widths[idx] = col.minWidth;
        available -= col.minWidth;
        remaining.delete(idx);
        locked = true;
      }
    }

    if (!locked) {
      for (const idx of remaining) {
        const col = plan.columns[idx];
        if (col) widths[idx] = (available * col.weight) / remWeight;
      }
      break;
    }
  }

  // Round to whole pixels while keeping the sum equal to tableWidth so borders stay crisp.
  const rounded = widths.map((w) => Math.floor(w));
  let remainder = Math.round(tableWidth) - rounded.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < rounded.length && remainder > 0; i++, remainder--) {
    rounded[i] = (rounded[i] ?? 0) + 1;
  }

  return {
    columnWidths: rounded,
    tableWidth: Math.round(tableWidth),
    needsHorizontalScroll,
  };
}
