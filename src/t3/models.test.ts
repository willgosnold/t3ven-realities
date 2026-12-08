import { describe, expect, test } from "bun:test";
import { decodeModelCatalog, describeModel, effortOf, levelFor, sameSelection, selectionFor, type ModelChoice } from "./models.ts";

const effort = (def: string, id = "effort") => ({
  id,
  label: "Reasoning",
  type: "select",
  options: [{ id: "low", label: "Low" }, { id: "medium", label: "Medium", isDefault: def === "medium" }, { id: "high", label: "High", isDefault: def === "high" }],
});
const model = (slug: string, name: string, descriptors: unknown[], extra = {}) => ({ slug, name, isCustom: false, capabilities: { optionDescriptors: descriptors }, ...extra });
const event = (providers: unknown[], extra = {}) => ({ version: 1, type: "snapshot", config: { providers, ...extra } });
const claude = (models: unknown[], extra = {}) => ({ instanceId: "claudeAgent", driver: "claudeAgent", displayName: "Claude", enabled: true, status: "ready", models, ...extra });

describe("decodeModelCatalog", () => {
  test("lists each ready provider's models with their reasoning levels", () => {
    const catalog = decodeModelCatalog(event([
      claude([model("claude-opus-5-5", "Claude Opus 5.5", [effort("medium"), { id: "fastMode", label: "Fast Mode", type: "boolean" }])]),
      { instanceId: "codex", displayName: "Codex", enabled: true, status: "ready", models: [model("gpt-6.1-terra", "GPT-6.1 Terra", [effort("medium", "reasoningEffort"), { id: "serviceTier", label: "Service Tier", type: "select", options: [{ id: "default", label: "Default" }] }])] },
    ]));
    expect(catalog).toEqual([
      { instanceId: "claudeAgent", provider: "Claude", model: "claude-opus-5-5", name: "Claude Opus 5.5", effort: { id: "effort", levels: [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }], default: "medium" } },
      { instanceId: "codex", provider: "Codex", model: "gpt-6.1-terra", name: "GPT-6.1 Terra", effort: { id: "reasoningEffort", levels: [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }], default: "medium" } },
    ]);
  });

  test("leaves out disabled or unready providers and legacy models", () => {
    const catalog = decodeModelCatalog(event([
      claude([model("claude-opus-5-5", "Claude Opus 5.5", []), model("claude-opus-4-8", "Claude Opus 4.8", [], { isLegacy: true })]),
      claude([model("x", "X", [])], { instanceId: "cursor", enabled: false }),
      claude([model("y", "Y", [])], { instanceId: "fx", status: "error" }),
    ]));
    expect(catalog?.map((c) => c.model)).toEqual(["claude-opus-5-5"]);
    expect(catalog?.[0]?.effort).toBeNull();
  });

  test("reads levels from capability profiles in a compact snapshot", () => {
    const compact = { type: "compactSnapshot", config: { providers: [claude([{ slug: "claude-haiku-5-5", name: "Claude Haiku 5.5", capabilities: { optionProfileId: "p0" } }])], modelCapabilityProfiles: { p0: [effort("high")] } } };
    expect(decodeModelCatalog(compact)?.[0]?.effort?.default).toBe("high");
  });

  test("is null for an event that carries no config", () => {
    expect(decodeModelCatalog({ type: "providerStatuses", providers: [] })).toBeNull();
    expect(decodeModelCatalog(null)).toBeNull();
  });
});

const opus: ModelChoice = { instanceId: "claudeAgent", provider: "Claude", model: "claude-opus-5-5", name: "Claude Opus 5.5", effort: { id: "effort", levels: [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "max", label: "Max" }], default: "medium" } };
const terra: ModelChoice = { instanceId: "codex", provider: "Codex", model: "gpt-6.1-terra", name: "GPT-6.1 Terra", effort: { id: "reasoningEffort", levels: [{ id: "low", label: "Low" }, { id: "high", label: "High" }], default: "low" } };
const kiro: ModelChoice = { instanceId: "kiro", provider: "Kiro", model: "default", name: "Kiro default", effort: null };

describe("the T-3PO model setting", () => {
  test("shows the model and level the thread has, or the model's default level", () => {
    expect(describeModel({ instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "low" }] }, [opus])).toBe("Claude Opus 5.5, Low");
    expect(describeModel({ instanceId: "claudeAgent", model: "claude-opus-5-5" }, [opus])).toBe("Claude Opus 5.5, Medium");
    expect(describeModel({ instanceId: "claudeAgent", model: "claude-sonnet-5-5", options: [{ id: "effort", value: "low" }] }, [opus])).toBe("claude-sonnet-5-5, low");
    expect(describeModel({ instanceId: "kiro", model: "default" }, [kiro])).toBe("Kiro default");
  });

  test("keeps the level when moving to a model that offers it, else takes the model's default", () => {
    expect(levelFor(terra, "low")).toBe("low");
    expect(levelFor(terra, "max")).toBe("low");
    expect(levelFor(opus, "max")).toBe("max");
    expect(levelFor(kiro, "low")).toBeNull();
    expect(effortOf({ instanceId: "codex", model: "gpt-6.1-terra", options: [{ id: "reasoningEffort", value: "high" }] }, terra)).toBe("high");
  });

  test("a new level on the same model keeps its other options; another model starts clean", () => {
    const current = { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "fastMode", value: true }, { id: "effort", value: "low" }] };
    expect(selectionFor(opus, "max", current)).toEqual({ instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "fastMode", value: true }, { id: "effort", value: "max" }] });
    expect(selectionFor(terra, "high", current)).toEqual({ instanceId: "codex", model: "gpt-6.1-terra", options: [{ id: "reasoningEffort", value: "high" }] });
    expect(selectionFor(kiro, null, current)).toEqual({ instanceId: "kiro", model: "default" });
    expect(sameSelection(selectionFor(opus, "low", current), current)).toBe(true);
  });
});
