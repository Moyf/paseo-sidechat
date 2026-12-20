import type { DraftSettings } from "./contracts";

type Controls = Array<
  | { type: "toggle"; key: string }
  | { type: "select"; key: string; choices: Array<{ value: string }> }
>;
interface Providers {
  listModels(provider: string, input: { cwd: string }): Promise<{
    models?: Array<{ id: string; aliases?: string[]; isSelectable?: boolean; thinkingOptions?: Array<{ id: string }>; defaultThinkingOptionId?: string }>;
    error?: string | null;
  }>;
  listControls(input: { provider: string; cwd: string; modeId?: string; thinkingOptionId?: string;
    providerOptions?: Record<string, unknown> }): Promise<{
    controls?: Controls;
    error?: string | null;
  }>;
}
type Source = {
  provider: string;
  cwd: string;
  model: string | null;
  thinkingOptionId?: string | null;
  effectiveThinkingOptionId?: string | null;
  runtimeInfo?: { thinkingOptionId?: string | null; model?: string | null } | null;
  options?: Record<string, unknown>;
  controls?: Controls;
};

export function validOptions(controls: Controls, values: Record<string, unknown>) {
  const result: Record<string, string | boolean> = {};
  for (const control of controls) {
    const value = values[control.key];
    if (control.type === "toggle" && typeof value === "boolean") result[control.key] = value;
    if (control.type === "select" && typeof value === "string" &&
        control.choices.some(choice => choice.value === value)) result[control.key] = value;
  }
  return result;
}

// Copy model settings only. Permissions, tools and session identity belong to the new agent.
export async function modelConfig(
  { providers }: { providers: Providers },
  main: Source,
  model = main.model ?? main.runtimeInfo?.model ?? "",
  draft: DraftSettings = {},
) {
  const provider = model ? `${main.provider}/${model}` : main.provider;
  const changed = model !== (main.model ?? main.runtimeInfo?.model ?? "");
  let thinkingOptionId = draft.thinkingOptionId ?? main.thinkingOptionId ??
    main.effectiveThinkingOptionId ?? main.runtimeInfo?.thinkingOptionId ?? undefined;
  let controls = main.controls ?? [];
  const inherited = { ...main.options };
  // Raw Codex overrides would take precedence over the selected permission preset.
  if (main.provider === "codex") {
    delete inherited.approval_policy;
    delete inherited.sandbox_mode;
    delete inherited.sandbox_workspace_write;
  }
  if (changed || draft.thinkingOptionId) {
    const catalog = await providers.listModels(main.provider, { cwd: main.cwd });
    const target = catalog.models?.find(m => m.isSelectable !== false && (m.id === model || m.aliases?.includes(model)));
    if (changed && !target) throw new Error(catalog.error || "SIDECHAT_INVALID_OPTION");
    if (!target?.thinkingOptions?.some(o => o.id === thinkingOptionId)) {
      if (draft.thinkingOptionId) throw new Error(catalog.error || "SIDECHAT_INVALID_OPTION");
      thinkingOptionId = target?.defaultThinkingOptionId;
    }
  }
  if (changed || draft.options) {
    const result = await providers.listControls({
      provider, cwd: main.cwd, modeId: draft.modeId, thinkingOptionId,
      providerOptions: { ...(!changed && inherited), ...draft.options },
    });
    if (result.error && draft.options) throw new Error(result.error);
    controls = result.controls ?? (changed ? [] : controls);
  }
  const overrides = validOptions(controls, draft.options ?? {});
  if (Object.keys(overrides).length !== Object.keys(draft.options ?? {}).length) {
    throw new Error("SIDECHAT_INVALID_OPTION");
  }
  const options = { ...(changed ? validOptions(controls, inherited) : inherited), ...overrides };
  return {
    provider,
    ...(thinkingOptionId ? { thinkingOptionId } : {}),
    ...(Object.keys(options).length ? { options } : {}),
  };
}
