import fs from "node:fs";
import path from "node:path";
import type { State, OxlintRule, RuleStatus } from "./types.js";
import { loadRules } from "./oxlint/rules.js";
import { INITIAL_STATE, VERSIONS } from "./config.js";
import { createRuleIndex, ruleKey } from "./oxlint/rule-keys.js";

type LocalPackage = {
  version?: string;
  peerDependencies?: Record<string, string>;
};

function readLocalPackage(pkg: string): LocalPackage | null {
  try {
    const pkgJsonPath = path.join(process.cwd(), "node_modules", pkg, "package.json");
    return JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
  } catch {
    return null;
  }
}

function minVersionFromRange(range: string | undefined): string | undefined {
  return range?.match(/\d+\.\d+\.\d+/)?.[0];
}

export function resolveVersions(): { oxlintVersion: string; tsgolintVersion: string } {
  const oxlint = readLocalPackage("oxlint");
  const tsgolint = readLocalPackage("oxlint-tsgolint");

  if (!oxlint?.version) {
    return { oxlintVersion: VERSIONS.OXLINT, tsgolintVersion: VERSIONS.TSGOLINT };
  }

  const tsgolintVersion =
    tsgolint?.version ??
    minVersionFromRange(oxlint.peerDependencies?.["oxlint-tsgolint"]) ??
    VERSIONS.TSGOLINT;

  return { oxlintVersion: oxlint.version, tsgolintVersion };
}

let state: State = {
  oxlintVersion: VERSIONS.OXLINT,
  tsgolintVersion: VERSIONS.TSGOLINT,
  activePane: INITIAL_STATE.ACTIVE_PANE,
  selectedCategoryIndex: INITIAL_STATE.SELECTED_CATEGORY_INDEX,
  selectedRuleIndex: INITIAL_STATE.SELECTED_RULE_INDEX,
  categoryScroll: INITIAL_STATE.CATEGORY_SCROLL,
  ruleScroll: INITIAL_STATE.RULE_SCROLL,
  isLintInProgress: INITIAL_STATE.IS_LINT_IN_PROGRESS,
  message: INITIAL_STATE.MESSAGE,
  messageType: INITIAL_STATE.MESSAGE_TYPE,
  categories: [],
  rules: [],
  ruleIndex: createRuleIndex([]),
  rulesByCategory: {},
  config: {},
  configPath: INITIAL_STATE.CONFIG_PATH,
  showInsights: INITIAL_STATE.SHOW_INSIGHTS,
  insightsData: INITIAL_STATE.INSIGHTS_DATA,
};

export function initializeState(): void {
  state = { ...state, ...resolveVersions() };
  state = { ...state, ...loadRules() };
}

export function getState(): State {
  return state;
}

export function setState(newState: State): void {
  state = newState;
}

export function setMessage(message: string, messageType: State["messageType"]): void {
  state.message = message;
  state.messageType = messageType;
}

export function setLintInProgress(inProgress: boolean): void {
  state.isLintInProgress = inProgress;
}

export function toggleInsights(show?: boolean): void {
  state.showInsights = show ?? !state.showInsights;
}

export function setInsightsData(data: any): void {
  state.insightsData = data;
}

export function updateRuleHits(diagnostics: { code?: string }[], lintedRules: OxlintRule[]): void {
  const hitCounts = new Map<OxlintRule, number>();
  for (const { code } of diagnostics) {
    const rule = state.ruleIndex.fromDiagnostic(code);
    if (rule) hitCounts.set(rule, (hitCounts.get(rule) ?? 0) + 1);
  }

  for (const rule of lintedRules) rule.hits = 0;
  for (const [rule, count] of hitCounts) rule.hits = count;
}

export function updateConfigRule(rule: OxlintRule, newStatus: RuleStatus): void {
  const rules = (state.config.rules ??= {});
  const existingKey = Object.keys(rules).find((key) => state.ruleIndex.fromConfigKey(key) === rule);
  rules[existingKey ?? ruleKey(rule)] = newStatus;
}

export function getCurrentCategory(): string {
  return state.categories[state.selectedCategoryIndex];
}

export function getCurrentCategoryRules(): OxlintRule[] {
  return state.rulesByCategory[getCurrentCategory()] || [];
}
