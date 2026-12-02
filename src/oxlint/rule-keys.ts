import type { OxlintRule } from "../types.js";

const DEFAULT_PLUGINS = new Set(["eslint", "oxc", "typescript", "unicorn"]);

const SCOPE_ALIASES: Record<string, string> = {
  "@typescript-eslint": "typescript",
  "@next/next": "nextjs",
};

function normalizeScope(scope: string): string {
  return SCOPE_ALIASES[scope] ?? scope.replaceAll("-", "_");
}

export function ruleKey(rule: Pick<OxlintRule, "scope" | "value">): string {
  return `${rule.scope}/${rule.value}`;
}

export function pluginFlag(scope: string): string | undefined {
  return DEFAULT_PLUGINS.has(scope) ? undefined : `--${scope.replaceAll("_", "-")}-plugin`;
}

export function isFixable(rule: OxlintRule): boolean {
  return !!rule.fix && rule.fix !== "none" && rule.fix !== "pending";
}

export function createRuleIndex(rules: OxlintRule[]) {
  const byKey = new Map<string, OxlintRule>();
  const byName = new Map<string, OxlintRule>();

  for (const rule of rules) {
    byKey.set(ruleKey(rule), rule);
    if (!byName.has(rule.value)) byName.set(rule.value, rule);
  }

  return {
    fromConfigKey(key: string): OxlintRule | undefined {
      const slash = key.lastIndexOf("/");
      if (slash === -1) return byName.get(key);
      return byKey.get(`${normalizeScope(key.slice(0, slash))}/${key.slice(slash + 1)}`);
    },
    fromDiagnostic(code: string | undefined): OxlintRule | undefined {
      const match = code?.match(/^(.+)\((.+)\)$/);
      return match ? byKey.get(`${normalizeScope(match[1])}/${match[2]}`) : undefined;
    },
  };
}

export type RuleIndex = ReturnType<typeof createRuleIndex>;
