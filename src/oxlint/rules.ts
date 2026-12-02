import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { exit, argv } from "node:process";
import type { OxlintRule, OxlintConfig, RuleStatus } from "../types.js";
import { getState } from "../state.js";
import { createRuleIndex, isFixable, type RuleIndex } from "./rule-keys.js";

const DEFAULT_CONFIG_FILES = [".oxlintrc.json", ".oxlintrc.jsonc"];

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export function loadDescriptions() {
  const compressedPath = path.join(currentDir, "rule-descriptions.br");
  if (fs.existsSync(compressedPath)) {
    return JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(compressedPath)).toString());
  }
  return undefined;
}

function fetchRulesFromOxlint(): any[] {
  try {
    const raw = execSync(`npx -q --yes oxlint@${getState().oxlintVersion} --rules --format=json`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return JSON.parse(raw);
  } catch (error) {
    console.error("Error: Couldn't run 'npx oxlint'.", error);
    exit(1);
    return [];
  }
}

function loadConfig(): { config: OxlintConfig; configPath: string | null } {
  let config: OxlintConfig = {
    rules: {},
    categories: {},
  };
  let configPath: string | null = null;

  const userConfigPath = argv[2];
  if (userConfigPath && fs.existsSync(userConfigPath)) {
    configPath = userConfigPath;
  } else {
    configPath = DEFAULT_CONFIG_FILES.find((file) => fs.existsSync(file)) ?? null;
  }

  if (configPath) {
    try {
      config = JSON.parse(
        fs
          .readFileSync(configPath, "utf8")
          .replace(/^\uFEFF/, "") // Remove BOM
          .replace(/"(?:[^"\\]|\\.)*"|(\/\/.*|\/\*[\s\S]*?\*\/)/g, (m, g) => (g ? "" : m)) // Remove comments
          .replace(/,(\s*[}\]])/g, "$1"), // Remove trailing commas
      );
    } catch (error) {
      console.error("Error: Couldn't parse config: ", error);
    }
  }
  return { config, configPath };
}

function createRules(
  rulesData: any[],
  descriptions: Record<string, Record<string, string>> | undefined,
  config: OxlintConfig,
): { rules: OxlintRule[]; ruleIndex: RuleIndex } {
  const rules: OxlintRule[] = rulesData.map((rule) => ({
    ...rule,
    description: descriptions?.[rule.scope]?.[rule.value],
    configStatus: "off",
    isActive: false,
  }));
  const ruleIndex = createRuleIndex(rules);

  const configured = new Map<OxlintRule, RuleStatus>();
  for (const [key, value] of Object.entries(config.rules ?? {})) {
    const rule = ruleIndex.fromConfigKey(key);
    if (rule) configured.set(rule, Array.isArray(value) ? value[0] : value);
  }

  for (const rule of rules) {
    const status = configured.get(rule) ?? config.categories?.[rule.category] ?? "off";
    rule.configStatus = status;
    rule.isActive = status === "error" || status === "warn";
  }

  return { rules, ruleIndex };
}

function categorizeRules(rules: OxlintRule[]): Record<string, OxlintRule[]> {
  const map: Record<string, OxlintRule[]> = {};
  const scopes: Record<string, OxlintRule[]> = {};

  for (const rule of rules) {
    (map[rule.category] ??= []).push(rule);
    if (rule.scope) (scopes[rule.scope] ??= []).push(rule);
  }

  map["fixable"] = rules.filter(isFixable);
  map["default"] = rules.filter((rule) => rule.default === true);
  map["type-aware"] = rules.filter((rule) => rule.type_aware === true);

  return { ...map, ...scopes };
}

export function loadRules() {
  const descriptions = loadDescriptions();
  const rulesData = fetchRulesFromOxlint();
  const { config, configPath } = loadConfig();
  const { rules, ruleIndex } = createRules(rulesData, descriptions, config);
  const rulesByCategory = categorizeRules(rules);

  const specialCategories = ["default", "fixable", "type-aware"];

  const ruleCategories = new Set(rulesData.map((r: any) => r.category));
  const allKeys = Object.keys(rulesByCategory);
  const scopes = allKeys.filter((k) => !specialCategories.includes(k) && !ruleCategories.has(k));
  const categories = allKeys.filter((k) => !specialCategories.includes(k) && ruleCategories.has(k));

  const groupedCategories = [
    ...categories.toSorted(),
    "-SCOPES",
    ...scopes.toSorted(),
    "-FILTERS",
    ...specialCategories,
  ];

  rulesByCategory["-SCOPES"] = [];
  rulesByCategory["-FILTERS"] = [];

  return {
    categories: groupedCategories,
    rules,
    ruleIndex,
    rulesByCategory,
    config,
    configPath,
  };
}
