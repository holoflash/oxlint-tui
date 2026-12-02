import type { OxlintRule } from "../types.js";
import { isFixable, type RuleIndex } from "../oxlint/rule-keys.js";

type Diagnostic = { code?: string };

export function calculateCategoryCounts(
  insightsData: Diagnostic[],
  rulesByCategory: Record<string, OxlintRule[]>,
  ruleIndex: RuleIndex,
): Record<string, number> {
  const groupsByRule = new Map<OxlintRule, string[]>();
  for (const [groupName, rules] of Object.entries(rulesByCategory)) {
    for (const rule of rules) {
      const groups = groupsByRule.get(rule);
      if (groups) groups.push(groupName);
      else groupsByRule.set(rule, [groupName]);
    }
  }

  const categoryCounts: Record<string, number> = {};
  for (const { code } of insightsData) {
    const rule = ruleIndex.fromDiagnostic(code);
    for (const group of (rule && groupsByRule.get(rule)) ?? []) {
      categoryCounts[group] = (categoryCounts[group] ?? 0) + 1;
    }
  }

  return categoryCounts;
}

export function sortCategoriesByCount(
  categories: string[],
  categoryCounts: Record<string, number>,
): Array<{ name: string; count: number }> {
  return categories
    .filter((category) => !category.startsWith("-"))
    .map((category) => ({
      name: category,
      count: categoryCounts[category] || 0,
    }))
    .filter((item) => item.count > 0)
    .toSorted((a, b) => b.count - a.count);
}

export function calculateFixabilityStats(
  insightsData: Diagnostic[],
  ruleIndex: RuleIndex,
): { fixable: number; notFixable: number } {
  const fixable = insightsData.filter(({ code }) => {
    const rule = ruleIndex.fromDiagnostic(code);
    return rule !== undefined && isFixable(rule);
  }).length;

  return { fixable, notFixable: insightsData.length - fixable };
}
