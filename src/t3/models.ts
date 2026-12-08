// The models a T3 server can run, as T3 Code's model picker reads them from the server config
// stream. Decoded at the boundary into ModelChoice; the T-3PO setting reads only these.
import type { ModelSelection } from "./types.ts";

/** A model's reasoning control: `effort` for Claude, `reasoningEffort` for Codex. */
export interface Effort {
  /** The option id the level is sent under. */
  id: string;
  levels: { id: string; label: string }[];
  /** The level T3 uses when none is chosen. */
  default: string | null;
}

/** One model the server can run now. */
export interface ModelChoice {
  instanceId: string;
  /** The provider's name, such as `Claude` or `Codex`. */
  provider: string;
  /** The model's slug, as a thread's `modelSelection` names it. */
  model: string;
  name: string;
  effort: Effort | null;
}

/**
 * One snapshot of the config stream, without what a model list does not need. The flags are
 * the ones T3 Code's own clients send to leave out workspace snapshots and command catalogs.
 */
export const MODEL_CATALOG_REQUEST = {
  tag: "subscribeServerConfig",
  payload: { omitKeybindings: true, workspaceSnapshotsOnDemand: true, providerCatalogsOnDemand: true, providerCatalogDigests: true },
} as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** The select control T3 marks as reasoning, or the one whose id says effort. */
function decodeEffort(descriptors: unknown): Effort | null {
  if (!Array.isArray(descriptors)) return null;
  const selects = descriptors.filter((d): d is Obj => isObj(d) && d.type === "select" && typeof d.id === "string" && Array.isArray(d.options));
  const d = selects.find((s) => s.role === "reasoning") ?? selects.find((s) => /effort/i.test(String(s.id)));
  if (!d) return null;
  const options = (d.options as unknown[]).filter(isObj);
  const levels = options.flatMap((o) => (text(o.id) ? [{ id: o.id as string, label: text(o.label) ?? (o.id as string) }] : []));
  if (!levels.length) return null;
  const marked = options.find((o) => o.isDefault === true);
  return { id: d.id as string, levels, default: text(d.currentValue) ?? (marked ? text(marked.id) : null) };
}

/**
 * The models of every provider that is enabled and ready, in the server's order, from one config
 * stream event. Legacy models are left out, as T3 Code's picker hides them. Null when the event
 * carries no config.
 */
export function decodeModelCatalog(event: unknown): ModelChoice[] | null {
  if (!isObj(event) || (event.type !== "snapshot" && event.type !== "compactSnapshot") || !isObj(event.config)) return null;
  const providers = Array.isArray(event.config.providers) ? event.config.providers.filter(isObj) : [];
  const profiles = isObj(event.config.modelCapabilityProfiles) ? event.config.modelCapabilityProfiles : {};
  return providers
    .filter((p) => p.enabled === true && p.status === "ready" && text(p.instanceId) && Array.isArray(p.models))
    .flatMap((p) =>
      (p.models as unknown[]).filter(isObj).flatMap((m): ModelChoice[] => {
        const slug = text(m.slug);
        if (!slug || m.isLegacy === true) return [];
        const caps = isObj(m.capabilities) ? m.capabilities : {};
        const descriptors = caps.optionDescriptors ?? (typeof caps.optionProfileId === "string" ? profiles[caps.optionProfileId] : undefined);
        return [{ instanceId: p.instanceId as string, provider: text(p.displayName) ?? (p.instanceId as string), model: slug, name: text(m.name) ?? slug, effort: decodeEffort(descriptors) }];
      }),
    );
}

/** The level a selection runs at: its own, or the model's default. */
export function effortOf(selection: ModelSelection, choice: ModelChoice | undefined): string | null {
  if (!choice?.effort) return null;
  const set = selection.options?.find((o) => o.id === choice.effort!.id)?.value;
  return typeof set === "string" ? set : choice.effort.default;
}

/** `level` if the model offers it, otherwise the model's default. Moving between models keeps the level where it can. */
export function levelFor(choice: ModelChoice, level: string | null): string | null {
  if (!choice.effort) return null;
  return choice.effort.levels.some((l) => l.id === level) ? level : choice.effort.default ?? choice.effort.levels[0]!.id;
}

/**
 * The selection for `choice` at `level`. The same model keeps the thread's other options, such as
 * fast mode; another model starts from its own defaults.
 */
export function selectionFor(choice: ModelChoice, level: string | null, current: ModelSelection | null): ModelSelection {
  const same = current?.instanceId === choice.instanceId && current.model === choice.model;
  const effortId = choice.effort?.id;
  const kept = same ? (current.options ?? []).filter((o) => o.id !== effortId) : [];
  const options = effortId && level ? [...kept, { id: effortId, value: level }] : kept;
  return { instanceId: choice.instanceId, model: choice.model, ...(options.length ? { options } : {}) };
}

export const choiceOf = (catalog: readonly ModelChoice[], s: ModelSelection): ModelChoice | undefined =>
  catalog.find((c) => c.instanceId === s.instanceId && c.model === s.model);

/** `Claude Opus 5.5, Low`. A model the server no longer lists shows by its slug. */
export function describeModel(s: ModelSelection, catalog: readonly ModelChoice[]): string {
  const choice = choiceOf(catalog, s);
  const level = effortOf(s, choice) ?? (s.options?.find((o) => /effort/i.test(o.id))?.value as string | undefined) ?? null;
  const label = choice?.effort?.levels.find((l) => l.id === level)?.label ?? level;
  return label ? `${choice?.name ?? s.model}, ${label}` : (choice?.name ?? s.model);
}

/** Same model, same options, in any order. */
export function sameSelection(a: ModelSelection, b: ModelSelection): boolean {
  const opts = (s: ModelSelection) => JSON.stringify([...(s.options ?? [])].sort((x, y) => x.id.localeCompare(y.id)));
  return a.instanceId === b.instanceId && a.model === b.model && opts(a) === opts(b);
}
