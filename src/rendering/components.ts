import type { OxlintRule, RuleStatus, TuiBox } from "../types.js";
import type { RuleIndex } from "../oxlint/rule-keys.js";
import { ANSI, BOX, LABELS, DETAIL_FIELDS, DIMENSIONS, INSIGHTS, DETAILS } from "../config.js";
import { colorize, writeAt, truncateWithEllipsis, wrapString } from "./helpers.js";
import { calculateScrollThumb } from "./layout.js";
import { FIXABILITY, summarizeViolations, type InsightRow } from "./insights-utils.js";

const STATUS_COLORS: Record<RuleStatus, string> = {
  error: ANSI.error,
  warn: ANSI.warn,
  off: ANSI.dim,
};

export function getCategoryColor(rules: OxlintRule[]): string {
  const status = rules[0]?.configStatus;
  if (!status || rules.some((rule) => rule.configStatus !== status)) return ANSI.dim;
  return STATUS_COLORS[status];
}

export function drawBoxFrame(
  buffer: string[],
  tuiBox: TuiBox,
  title: string,
  borderColor: string,
  getScrollbarChar?: (rowIndex: number) => string,
): void {
  const { col, row, width, height } = tuiBox;
  const innerHeight = height - DIMENSIONS.BOX_BORDER;

  const titleClean = truncateWithEllipsis(title, width - DIMENSIONS.TITLE_PADDING);
  const topBorder = `${borderColor}${BOX.topLeft}${BOX.horizontal} ${titleClean} `.padEnd(
    width + borderColor.length - 1,
    BOX.horizontal,
  );

  writeAt({ buffer, row, col, content: `${topBorder}${BOX.topRight}${ANSI.reset}` });

  for (let i = 1; i <= innerHeight; i++) {
    const rightChar = getScrollbarChar ? getScrollbarChar(i - 1) : BOX.vertical;
    writeAt({
      buffer,
      row: row + i,
      col,
      content: `${borderColor}${BOX.vertical}${" ".repeat(width - DIMENSIONS.BOX_BORDER)}${rightChar}${ANSI.reset}`,
    });
  }

  writeAt({
    buffer,
    row: row + height - 1,
    col,
    content: `${borderColor}${BOX.bottomLeft}${BOX.horizontal.repeat(width - DIMENSIONS.BOX_BORDER)}${BOX.bottomRight}${ANSI.reset}`,
  });
}

export function drawBox({
  buffer,
  items,
  selectedIndex,
  scrollOffset,
  isActive,
  title,
  tuiBox,
  getItemColor,
}: {
  buffer: string[];
  items: (OxlintRule | string)[];
  selectedIndex: number;
  scrollOffset: number;
  isActive: boolean;
  title: string;
  tuiBox: TuiBox;
  getItemColor?: (item: string) => string;
}): void {
  const borderColor = isActive ? ANSI.borderActive : ANSI.borderInactive;
  const innerHeight = tuiBox.height - DIMENSIONS.BOX_BORDER;

  const { needsScrollbar, thumbStart, thumbEnd } = calculateScrollThumb(
    items.length,
    innerHeight,
    scrollOffset,
  );

  const getScrollbarChar = (i: number) =>
    needsScrollbar && i >= thumbStart && i < thumbEnd ? BOX.verticalThick : BOX.vertical;

  drawBoxFrame(buffer, tuiBox, title, borderColor, getScrollbarChar);

  items.slice(scrollOffset, scrollOffset + innerHeight).forEach((item, i) => {
    const absoluteIndex = scrollOffset + i;
    const isRule = typeof item !== "string";
    const rawText = isRule ? (item.hits ? `${item.value} (${item.hits})` : item.value) : item;

    if (!isRule && rawText.startsWith("-")) {
      const label = rawText.replace(/-/g, "").trim();
      const innerWidth = tuiBox.width - DIMENSIONS.BOX_BORDER;
      const labelPart = `${BOX.horizontal} ${label} `;
      const remainingDashes = Math.max(0, innerWidth - labelPart.length);

      const rightChar =
        needsScrollbar && i >= thumbStart && i < thumbEnd ? BOX.rightTThick : BOX.rightT;

      const dividerLine = `${BOX.leftT}${labelPart}${BOX.horizontal.repeat(remainingDashes)}${rightChar}`;

      writeAt({
        buffer,
        row: tuiBox.row + 1 + i,
        col: tuiBox.col,
        content: `${borderColor}${dividerLine}${ANSI.reset}`,
      });
      return;
    }

    const display = truncateWithEllipsis(rawText, tuiBox.width - DIMENSIONS.CONTENT_PADDING).padEnd(
      tuiBox.width - DIMENSIONS.CONTENT_PADDING,
    );

    const itemColor = isRule
      ? item.hits
        ? ANSI.highlight
        : STATUS_COLORS[item.configStatus]
      : (getItemColor?.(item) ?? ANSI.dim);

    writeAt({ buffer, row: tuiBox.row + 1 + i, col: tuiBox.col + 2, content: "" });

    if (absoluteIndex === selectedIndex) {
      buffer.push(
        isActive ? colorize(display, ANSI.selectedBg) : colorize(display, ANSI.dim + ANSI.inverse),
      );
    } else {
      buffer.push(colorize(display, itemColor));
    }
  });
}

export function drawToggled({
  buffer,
  rules,
  tuiBox,
  isActive,
}: {
  buffer: string[];
  rules: OxlintRule[];
  tuiBox: TuiBox;
  isActive: boolean;
}): void {
  const innerHeight = tuiBox.height - DIMENSIONS.BOX_BORDER;
  const borderColor = isActive ? ANSI.borderActive : ANSI.borderInactive;
  drawBoxFrame(buffer, tuiBox, LABELS.toggled, borderColor);

  const counts = { error: 0, warn: 0, off: 0 };
  rules.forEach((r) => {
    if (r.configStatus === "error") counts.error++;
    else if (r.configStatus === "warn") counts.warn++;
    else counts.off++;
  });

  const lines = [
    { label: LABELS.error, count: counts.error, color: ANSI.error },
    { label: LABELS.warn, count: counts.warn, color: ANSI.warn },
    { label: LABELS.off, count: counts.off, color: ANSI.dim },
  ];

  lines.forEach((line, i) => {
    if (i < innerHeight) {
      const numStr = String(line.count).padStart(3);
      const labelStr = line.label.padEnd(tuiBox.width - DIMENSIONS.TOGGLED_LABEL_PADDING);
      writeAt({
        buffer,
        row: tuiBox.row + 1 + i,
        col: tuiBox.col + 2,
        content: colorize(`${labelStr}${numStr}`, line.color),
      });
    }
  });
}

export function drawDetails({
  buffer,
  rule,
  isActive,
  tuiBox,
}: {
  buffer: string[];
  rule: OxlintRule | undefined;
  isActive: boolean;
  tuiBox: TuiBox;
}): void {
  const borderColor = isActive ? ANSI.borderActive : ANSI.borderInactive;
  const innerHeight = tuiBox.height - DIMENSIONS.BOX_BORDER;

  drawBoxFrame(buffer, tuiBox, LABELS.details, borderColor);

  if (!rule) return;

  const metadata: [string, string][] = [
    [DETAIL_FIELDS[0], rule.value],
    [DETAIL_FIELDS[1], colorize(rule.configStatus.toUpperCase(), STATUS_COLORS[rule.configStatus])],
    [DETAIL_FIELDS[2], rule.category],
    [DETAIL_FIELDS[3], rule.scope],
    [DETAIL_FIELDS[4], rule.fix || LABELS.na],
    [DETAIL_FIELDS[5], rule.default ? LABELS.yes : LABELS.no],
    [DETAIL_FIELDS[6], rule.type_aware ? LABELS.yes : LABELS.no],
  ];

  let line = 0;

  metadata.forEach(([lbl, val]) => {
    if (line < innerHeight) {
      writeAt({
        buffer,
        row: tuiBox.row + 1 + line,
        col: tuiBox.col + 2,
        content: `${colorize(lbl.padEnd(DIMENSIONS.LABEL_WIDTH), ANSI.highlight)} ${val}`,
      });
      line++;
    }
  });

  if (line < innerHeight - 1) line++;
  if (line < innerHeight) {
    writeAt({
      buffer,
      row: tuiBox.row + 1 + line,
      col: tuiBox.col + 2,
      content: LABELS.description,
    });
    line++;

    const cleanDesc = (rule.description ?? LABELS.na).replace(/\s+/g, " ").trim();
    const chunks = wrapString(cleanDesc, tuiBox.width - DETAILS.DESCRIPTION_WRAP_PADDING);

    chunks.forEach((chunk) => {
      if (line < innerHeight) {
        writeAt({
          buffer,
          row: tuiBox.row + 1 + line,
          col: tuiBox.col + 2,
          content: colorize(chunk, ANSI.dim),
        });
        line++;
      }
    });
  }

  const footerLine = Math.max(line + 1, innerHeight - 1);
  if (footerLine < innerHeight + 1) {
    writeAt({
      buffer,
      row: tuiBox.row + 1 + footerLine,
      col: tuiBox.col + 2,
      content: `Hit ${colorize("d", ANSI.highlight)} to open docs`,
    });
  }
}

const FIXABILITY_COLORS: Record<string, string> = {
  [FIXABILITY.fixable]: ANSI.success,
  [FIXABILITY.manual]: ANSI.warn,
};

function drawInsightSection({
  buffer,
  row,
  col,
  maxRow,
  title,
  rows,
  total,
  colors = {},
}: {
  buffer: string[];
  row: number;
  col: number;
  maxRow: number;
  title: string;
  rows: InsightRow[];
  total: number;
  colors?: Record<string, string>;
}): number {
  writeAt({ buffer, row, col, content: colorize(title, ANSI.highlight) });

  rows.forEach((item, index) => {
    const itemRow = row + 1 + index;
    if (itemRow > maxRow) return;

    const count = colorize(
      String(item.count).padStart(INSIGHTS.COUNT_WIDTH),
      colors[item.name] ?? ANSI.highlight,
    );
    const percent = colorize(
      `${((item.count / total) * 100).toFixed(1)}%`.padStart(INSIGHTS.PERCENT_WIDTH),
      ANSI.dim,
    );
    writeAt({
      buffer,
      row: itemRow,
      col,
      content: `${item.name.padEnd(INSIGHTS.LABEL_WIDTH)}${count}${percent}`,
    });
  });

  return row + 1 + rows.length;
}

export function drawInsightsView({
  buffer,
  tuiBox,
  insightsData,
  ruleIndex,
}: {
  buffer: string[];
  tuiBox: TuiBox;
  insightsData: any[];
  ruleIndex: RuleIndex;
}): void {
  drawBoxFrame(buffer, tuiBox, LABELS.insights, ANSI.highlight);

  const messageRow = tuiBox.row + INSIGHTS.TITLE_SPACING;
  const contentCol = tuiBox.col + INSIGHTS.PADDING;

  if (!insightsData) {
    writeAt({
      buffer,
      row: messageRow,
      col: contentCol,
      content: colorize("Generating Insights...", ANSI.highlight),
    });
    return;
  }

  if (insightsData.length === 0) {
    writeAt({
      buffer,
      row: messageRow,
      col: contentCol,
      content: colorize("No rule violations found!", ANSI.success),
    });
    return;
  }

  const total = insightsData.length;
  const { byCategory, byPlugin, byFixability } = summarizeViolations(insightsData, ruleIndex);
  const maxRow = tuiBox.row + tuiBox.height - DIMENSIONS.BOX_BORDER - 1;
  const sectionRow = messageRow + INSIGHTS.TITLE_SPACING;
  const section = { buffer, maxRow, total };

  writeAt({
    buffer,
    row: messageRow,
    col: contentCol,
    content: `${colorize("Violations", ANSI.highlight)} ${colorize(`(${total} total)`, ANSI.dim)}`,
  });

  const fixabilityRow = drawInsightSection({
    ...section,
    row: sectionRow,
    col: contentCol,
    title: "By category",
    rows: byCategory,
  });
  drawInsightSection({
    ...section,
    row: fixabilityRow + 1,
    col: contentCol,
    title: "Fixability",
    rows: byFixability,
    colors: FIXABILITY_COLORS,
  });
  drawInsightSection({
    ...section,
    row: sectionRow,
    col: contentCol + INSIGHTS.COLUMN_WIDTH,
    title: "By plugin",
    rows: byPlugin,
  });
}
