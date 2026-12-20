type Model = {
  id: string;
  aliases?: string[];
  isDefault?: boolean;
  isSelectable?: boolean;
  defaultThinkingOptionId?: string;
};

type Entry = { provider: string; status: string; enabled: boolean; models?: Model[] };
type Catalog = {
  snapshot(input: { cwd: string }): Promise<{ entries: Entry[] }>;
  listModels(provider: string, input: { cwd: string }): Promise<{ models?: Model[]; error?: string | null }>;
};

export function available(entry: Entry) {
  return entry.enabled && entry.status === "ready";
}

export function findModel<T extends Model>(models: T[], id?: string | null): T | undefined {
  const selectable = models.filter(model => model.isSelectable !== false);
  return id
    ? selectable.find(model => model.id === id) ?? selectable.find(model => model.aliases?.includes(id))
    : selectable.find(model => model.isDefault) ?? selectable[0];
}

/** Resolve the target before reading the parent timeline. Never carry a different provider's
 * options, permission ID, runtime model or reasoning preference across this boundary. */
export async function sideSource<T extends {
  cwd: string;
  provider: string;
  model: string | null;
  runtimeInfo?: { model?: string | null } | null;
}>(catalog: Catalog, main: T, provider = main.provider, requestedModel?: string | null) {
  const { cwd } = main;
  const same = provider === main.provider;
  const inherited = requestedModel || main.model || main.runtimeInfo?.model;
  if (same && inherited) return { source: main, model: inherited };
  let models: Model[] | undefined;
  if (!same) {
    const snapshot = await catalog.snapshot({ cwd }).catch(() => null);
    const entry = snapshot?.entries.find(item => item.provider === provider && available(item));
    if (!entry) throw new Error("SIDECHAT_INVALID_PROVIDER");
    models = entry.models;
  }
  if (!models?.length) {
    const result = await catalog.listModels(provider, { cwd }).catch(() => null);
    if (!result || result.error) throw new Error("SIDECHAT_INVALID_PROVIDER");
    models = result.models ?? [];
  }
  const target = findModel(models, requestedModel);
  // The SDK requires provider/model for both control discovery and agent creation.
  if (!target) throw new Error(requestedModel ? "SIDECHAT_INVALID_OPTION" : "SIDECHAT_NO_MODEL");
  const model = target.id;
  const source = same ? { ...main, model } : { cwd, provider, model, thinkingOptionId: target.defaultThinkingOptionId };
  return { source, model };
}
