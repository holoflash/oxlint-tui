import { spawn } from "node:child_process";
import { platform } from "node:process";
import type { LintOptions, OxlintRule, RuleStatus } from "../types.js";
import {
  getState,
  setMessage,
  setLintInProgress,
  updateRuleHits,
  setInsightsData,
} from "../state.js";
import { render } from "../rendering/render.js";
import { pluginFlag, ruleKey } from "./rule-keys.js";

const SEVERITY_FLAGS: Record<RuleStatus, string> = { error: "-D", warn: "-W", off: "-A" };

function getLintedRules({ rule, rules, isRunAll }: LintOptions): OxlintRule[] {
  const state = getState();
  if (rule) return [rule];
  if (rules && rules.length > 0) return rules;
  if (isRunAll) return state.rules;
  return state.rules.filter((r) => r.isActive);
}

function buildRuleArgs(
  options: LintOptions,
  lintedRules: OxlintRule[],
): { ruleArgs: string[]; pluginRules: OxlintRule[] } {
  if (options.isRunAll) {
    return { ruleArgs: ["-A", "all", "-W", "all"], pluginRules: lintedRules };
  }
  if (options.rule || (options.rules && options.rules.length > 0)) {
    const ruleArgs = ["-A", "all", ...lintedRules.flatMap((r) => ["-D", ruleKey(r)])];
    return { ruleArgs, pluginRules: lintedRules };
  }

  const { config, ruleIndex } = getState();
  const ruleArgs: string[] = [];
  const pluginRules: OxlintRule[] = [];

  for (const [key, value] of Object.entries(config.rules ?? {})) {
    const status = Array.isArray(value) ? value[0] : value;
    const flag = SEVERITY_FLAGS[status];
    if (!flag) continue;

    const target = ruleIndex.fromConfigKey(key);
    ruleArgs.push(flag, target ? ruleKey(target) : key);
    if (target && status !== "off") pluginRules.push(target);
  }

  return { ruleArgs, pluginRules };
}

function buildLintArgs(options: LintOptions): string[] {
  const state = getState();
  const lintedRules = getLintedRules(options);
  const { ruleArgs, pluginRules } = buildRuleArgs(options, lintedRules);
  const pluginFlags = new Set(pluginRules.flatMap((r) => pluginFlag(r.scope) ?? []));
  const typeAware = lintedRules.some((r) => r.type_aware === true);

  const args = ["-q", "--yes", "--package", `oxlint@${state.oxlintVersion}`];

  if (typeAware) {
    args.push("--package", `oxlint-tsgolint@${state.tsgolintVersion}`);
  }

  args.push("--", "oxlint", "--format=json", ...pluginFlags);

  if (typeAware) args.push("--type-aware");
  if (state.configPath) args.push("-c", state.configPath);

  return [...args, ...ruleArgs];
}

function buildLintMessage(options: LintOptions): string {
  const { rule, isRunAll, rules } = options;
  const state = getState();

  let message = isRunAll ? "Running all rules" : "Linting";

  if (rule) {
    const ruleName = `${rule.scope}/${rule.value}`;
    message += ` [${ruleName}]`;
  } else if (rules && rules.length > 0) {
    const category = state.categories[state.selectedCategoryIndex];
    if (rules.length === state.rulesByCategory[category]?.length) {
      message += ` category '${category}' (${rules.length} rules)`;
    } else {
      message += ` ${rules.length} rules`;
    }
  }
  message += "...";

  return message;
}

function processLintOutput(stdoutData: string, stderrData: string, options: LintOptions): void {
  try {
    const output = JSON.parse(stdoutData || "{}");
    const insightsData = output.diagnostics || [];
    setInsightsData(insightsData);

    updateRuleHits(insightsData, getLintedRules(options));

    const errors = insightsData.filter((d: any) => d.severity === "error").length;
    const warnings = insightsData.filter((d: any) => d.severity === "warning").length;

    if (insightsData.length > 0) {
      setMessage(
        `Found ${warnings} warning${warnings === 1 ? "" : "s"} and ${errors} error${errors === 1 ? "" : "s"}`,
        errors > 0 ? "error" : "warn",
      );
    } else {
      setMessage("Linting passed! 0 issues found.", "success");
    }
  } catch {
    const cleanError = stderrData
      .split("\n")
      .filter(
        (l) => !l.includes("experimental") && !l.includes("Breaking changes") && l.trim() !== "",
      )
      .join(" ");

    setMessage(cleanError ? `Error: ${cleanError.substring(0, 50)}...` : "Lint failed", "error");
  }
}

export function runLint(options: LintOptions = {}): void {
  const state = getState();
  if (state.isLintInProgress) return;

  setLintInProgress(true);
  setMessage(buildLintMessage(options), "info");
  render();

  const args = buildLintArgs(options);

  const isWin = platform === "win32";
  const cmd = isWin ? "cmd.exe" : "npx";
  const finalArgs = isWin ? ["/c", "npx", ...args] : args;

  const child = spawn(cmd, finalArgs, {
    windowsHide: true,
  });

  let stdoutData = "";
  let stderrData = "";

  child.stdout.on("data", (data) => {
    stdoutData += data;
  });

  child.stderr.on("data", (data) => {
    stderrData += data;
  });

  child.on("close", () => {
    setLintInProgress(false);
    processLintOutput(stdoutData, stderrData, options);
    render();
  });
}
