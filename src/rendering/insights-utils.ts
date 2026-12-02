import type { OxlintRule } from "../types.js";
import { isFixable, type RuleIndex } from "../oxlint/rule-keys.js";

export type InsightRow = { name: string; count: number };

export const FIXABILITY = {
  fixable: "Auto-fixable",
  manual: "Manual fix",
} as const;

const UNMATCHED = "other";

function groupViolations(
  rules: (OxlintRule | undefined)[],
  groupOf: (rule: OxlintRule) => string,
): InsightRow[] {
  const counts = new Map<string, number>();
  for (const rule of rules) {
    const name = rule ? groupOf(rule) : UNMATCHED;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .toSorted((a, b) => b.count - a.count);
}

export function summarizeViolations(insightsData: { code?: string }[], ruleIndex: RuleIndex) {
  const rules = insightsData.map(({ code }) => ruleIndex.fromDiagnostic(code));

  return {
    byCategory: groupViolations(rules, (rule) => rule.category),
    byPlugin: groupViolations(rules, (rule) => rule.scope),
    byFixability: groupViolations(rules, (rule) =>
      isFixable(rule) ? FIXABILITY.fixable : FIXABILITY.manual,
    ),
  };
}
