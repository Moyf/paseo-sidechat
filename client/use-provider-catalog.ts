import { usePaseo } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { validOptions } from "../shared/model-config";
import { available } from "../shared/provider-selection";

type Providers = ReturnType<typeof usePaseo>["providers"];
export type Provider = Awaited<ReturnType<Providers["snapshot"]>>["entries"][number];
export type Model = NonNullable<Provider["models"]>[number];
export type Mode = NonNullable<Provider["modes"]>[number];
export type Control = NonNullable<Awaited<ReturnType<Providers["listControls"]>>["controls"]>[number];

export function useProviderCatalog(current: string | undefined, cwd: string | undefined, live: boolean, open: boolean) {
  const { providers } = usePaseo();
  const [catalog, setCatalog] = useState<Provider[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!current || !cwd) return;
    let disposed = false;
    async function show(provider: string, cwd: string, snapshot: { entries: Provider[] } | null) {
      // A running agent keeps its provider even if discovery is temporarily unavailable.
      const entries: Provider[] = (snapshot?.entries ?? []).filter(entry =>
        entry.provider === provider || (!live && available(entry)));
      if (!entries.some(entry => entry.provider === provider)) {
        entries.unshift({ provider, status: "ready", enabled: true });
      }
      setCatalog(entries);
      const complete = await Promise.all(entries.map(async entry => {
        if (entry.models?.length) return entry;
        const result = await providers.listModels(entry.provider, { cwd }).catch(() => null);
        const next = { ...entry, models: result?.models ?? [], error: result?.error ?? entry.error };
        if (!disposed) setCatalog(prev => prev.map(item => item.provider === entry.provider ? next : item));
        return next;
      }));
      if (disposed) return;
      setFailed(!snapshot || complete.every(item => !!item.error));
      setLoading(false);
    }
    async function load(provider: string, cwd: string) {
      setLoading(true);
      const snapshot = await providers.snapshot({ cwd }).catch(() => null);
      if (disposed) return;
      await show(provider, cwd, snapshot);
      if (!disposed && open && !live && snapshot?.entries.some(e => e.enabled && e.status === "loading")) {
        const ready = await providers.waitForReady({ cwd }).catch(() => null);
        if (!disposed && ready) await show(provider, cwd, ready);
      }
    }
    void load(current, cwd);
    return () => { disposed = true; };
  }, [current, providers, cwd, live, open]);
  return { catalog, loading, failed };
}

type Details = {
  provider: string;
  model: string;
  key: string;
  modes?: Mode[];
  controls?: Control[];
  discovered?: Control[];
  options?: Record<string, unknown>;
  error?: boolean;
};

/** Live sessions can publish modes and controls that differ from the provider's draft catalog. */
export function useProviderDetails(
  active: boolean, threadId: string | undefined, provider: string | undefined, cwd: string | undefined,
  model: string, modeId: string | undefined, thinkingOptionId: string | undefined,
  overrides: Record<string, unknown>, modelChanged: boolean,
) {
  const { providers, agents } = usePaseo();
  const [details, setDetails] = useState<Details>();
  // Discover a new model without the old model's private keys. Replay only controls that
  // exist on the target, including if a choice has a smaller allowed range there.
  const sameTarget = details?.provider === provider && details?.model === model;
  const options = modelChanged ? validOptions(sameTarget ? details.discovered ?? [] : [], overrides) : overrides;
  const key = JSON.stringify({ modeId, thinkingOptionId, providerOptions: options });
  useEffect(() => {
    if (!active || !provider || !cwd) return;
    let disposed = false;
    async function load(provider: string, cwd: string) {
      const { providerOptions } = JSON.parse(key);
      const live = threadId ? (await agents.ref(threadId).refresh().catch(() => null))?.agent : undefined;
      if (disposed) return;
      const [permissions, features] = await Promise.all([
        live?.availableModes?.length ? { modes: live.availableModes, error: null } :
          providers.listModes(provider, { cwd }).catch(() => null),
        live?.controls ? { controls: live.controls, options: live.options, error: null } :
          !model ? null :
          providers.listControls({
            provider: provider + "/" + model,
            cwd, modeId, thinkingOptionId, providerOptions,
          }).catch(() => null),
      ]);
      if (disposed) return;
      setDetails(previous => ({
        provider, model, key, modes: permissions?.modes, controls: features?.controls, options: features?.options,
        // A toggle can change which controls are visible. Remember discovered keys so that
        // an option hiding its own control cannot start a show/hide request loop.
        discovered: Array.from(new Map([
          ...(previous?.provider === provider && previous.model === model ? previous.discovered ?? [] : []),
          ...(features?.controls ?? []),
        ].map(control => [control.key, control])).values()),
        error: !features || !!features.error || !permissions || !!permissions.error,
      }));
    }
    void load(provider, cwd);
    return () => { disposed = true; };
  }, [agents, providers, active, cwd, threadId, provider, model, modeId, thinkingOptionId, key]);
  if (!sameTarget) return undefined;
  return { ...details, current: details.key === key };
}
