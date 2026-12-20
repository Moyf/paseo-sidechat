import { useAgent, useComposers, useTranslation, type PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { Icon, Modal, ProviderIcon, SettingsCard } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { DraftSettings } from "../shared/contracts";
import { validOptions } from "../shared/model-config";
import { findModel } from "../shared/provider-selection";
import { messages } from "./messages";
import { ModelPicker } from "./model-picker";
import { ProviderControls, unattended, type ControlProps } from "./provider-controls";
import { useProviderCatalog, useProviderDetails, type Model } from "./use-provider-catalog";

export type Draft = { model?: string; settings?: DraftSettings };
interface Props {
  theme: PluginAgentPanelProps["theme"];
  agentId: string;
  thread?: { id: string; provider?: string; model: string | null };
  busy: boolean;
  saving: boolean;
  setSaving: (value: boolean) => void;
  draft: Draft;
  setDraft: (draft: Draft) => void;
}

export function ModelSettings({ theme, agentId, thread, busy, saving, setSaving, draft, setDraft }: Props) {
  const { t } = useTranslation(messages);
  const id = thread?.id ?? agentId;
  const [composer] = useComposers({ agentId: id });
  const agent = useAgent(id);
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [width, setWidth] = useState(0);
  const currentProvider = agent?.provider ?? composer?.agent.provider ?? thread?.provider;
  const currentModel = composer?.agent.model ?? agent?.model ?? thread?.model;
  const settings = thread ? undefined : draft.settings;
  const provider = settings?.provider ?? currentProvider;
  const switched = !!provider && provider !== currentProvider;
  const { catalog, loading, failed } = useProviderCatalog(currentProvider, agent?.cwd, !!thread, open);
  const entry = catalog.find(p => p.provider === provider);
  const requested = (thread ? undefined : draft.model) ?? (switched ? undefined : currentModel);
  const target = findModel(entry?.models ?? [], requested);
  const model = requested || target?.id || "";
  const label = target?.label || model || t("panel.sessionDefault");
  const efforts = (target?.thinkingOptions ?? []).map(o => ({ value: o.id, label: o.label || o.id }));
  const inherited = switched ? undefined : composer?.agent.thinking ?? agent?.thinkingOptionId;
  const selected = settings?.thinkingOptionId ?? inherited;
  const thinking = efforts.find(o => o.value === selected)?.value ??
    (model === currentModel ? selected : undefined) ?? target?.defaultThinkingOptionId;
  const thinkingLabel = efforts.find(o => o.value === thinking)?.label ?? thinking;
  const currentMode = switched ? undefined : composer?.agent.mode ?? agent?.currentModeId ?? undefined;
  const modeId = settings?.modeId ?? currentMode;
  const options = { ...(!switched && composer?.agent.options), ...settings?.options };
  const details = useProviderDetails(open || width >= 350 || !!settings?.options, thread?.id, provider, agent?.cwd, model,
    modeId, thinking, options, !thread && (switched || model !== currentModel));
  const modes = details?.modes ?? entry?.modes ?? [];
  // When the provider decides at launch, indicate that explicitly instead of guessing a preset.
  const providerDefault = !thread && !currentMode && modes.length > 0;
  const modeChoices = providerDefault ? [{ id: "", label: t("panel.providerDefault"), icon: "Settings2" }, ...modes] : modes;
  const controls = details?.controls ?? [];
  const values = validOptions(controls, { ...details?.options, ...options });
  const permission = modes.find(m => m.id === modeId);
  const running = busy || Boolean(thread && (agent?.status === "running" || agent?.status === "initializing"));
  const locked = saving || running || !currentProvider || Boolean(thread && (!composer || thread.id === agentId));
  const colors = theme.colors;
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 6 };

  // A model, permission or effort change may remove a control. Only discard incompatible
  // overrides after discovery for this exact draft succeeds, never while another request is pending.
  useEffect(() => {
    if (thread || !settings?.options || !details?.current || details.error || !details.controls) return;
    const compatible = validOptions(details.controls, settings.options);
    if (Object.keys(compatible).length === Object.keys(settings.options).length) return;
    setDraft({ ...draft, settings: { ...settings, options: Object.keys(compatible).length ? compatible : undefined } });
  }, [thread, draft, settings, details, setDraft]);

  // Only an existing side agent is editable. A new lane keeps its own draft until Send.
  async function change(next: Draft) {
    if (locked) return;
    setError("");
    if (!thread) {
      setDraft(next);
      setPicking(false);
      return;
    }
    if (!composer || thread.id === agentId) return;
    setSaving(true);
    try {
      if (next.settings?.modeId && next.settings.modeId !== currentMode) await composer.setMode(next.settings.modeId);
      if (next.model && next.model !== currentModel) await composer.setModel(next.model);
      if (next.settings?.thinkingOptionId) await composer.setThinking(next.settings.thinkingOptionId);
      if (next.settings?.options) await composer.setOptions(next.settings.options);
      setPicking(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setOpen(true);
    } finally {
      setSaving(false);
    }
  }

  function pick(nextProvider: string, next: Model) {
    if (provider === nextProvider && next.id === target?.id) {
      setPicking(false);
    } else if (thread) {
      if (provider === nextProvider) void change({ model: next.id });
    } else {
      const keep = provider === nextProvider ? settings : undefined;
      const compatible = next.thinkingOptions?.some(o => o.id === keep?.thinkingOptionId);
      void change({ model: next.id, settings: {
        ...(nextProvider !== currentProvider && { provider: nextProvider }),
        ...(keep?.modeId && { modeId: keep.modeId }),
        ...(keep?.options && { options: keep.options }),
        ...(compatible && { thinkingOptionId: keep?.thinkingOptionId }),
      } });
    }
  }

  function update(patch: DraftSettings) {
    void change(thread ? { settings: patch } : { ...draft, settings: { ...settings, ...patch } });
  }
  const fields: ControlProps = {
    theme, disabled: locked, efforts, thinking, controls, values, modes: modeChoices, modeId: modeId ?? "",
    onMode: modeId => update({ modeId: modeId || undefined }),
    onThinking: thinkingOptionId => update({ thinkingOptionId }),
    onOption: (key, value) => update({ options: { ...validOptions(controls, settings?.options ?? {}), [key]: value } }),
  };
  // Reserve a model label and fit the native toolbar controls as a group. On a narrow panel
  // everything stays accessible from one trigger, including providers with many extra controls.
  const inline = width >= 350 && width >= 160 + (efforts.length ? 126 : 0) + (modes.length ? 200 : 0) +
    controls.reduce((total, c) => total + (c.type === "toggle" ? 42 : 125), 0);
  const hint = running ? t("panel.busyHint") : thread ? t("panel.liveHint") :
    switched ? t("panel.switchHint", { provider: entry?.label || provider }) : t("panel.draftHint");

  return <View style={{ ...row, flex: 1, minWidth: 0 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    <Pressable accessibilityRole="button" accessibilityLabel={t("panel.modelSettings")}
      accessibilityHint={[entry?.label || provider, label, thinkingLabel, permission?.label].filter(Boolean).join(", ")}
      accessibilityState={{ expanded: open }} onPress={() => { setOpen(true); setPicking(false); setError(""); }}
      style={({ pressed }) => ({ ...row, flexShrink: 1, minWidth: 0, minHeight: 32, paddingHorizontal: 4,
        borderRadius: 8, backgroundColor: pressed ? colors.surface2 : undefined })}>
      {provider ? <ProviderIcon provider={provider} size={16} color={colors.foregroundMuted} /> :
        <Icon name="SlidersHorizontal" size={16} color={colors.foregroundMuted} />}
      {width >= 78 && <Text style={{ ...muted, flexShrink: 1 }} numberOfLines={1}>{label}</Text>}
      {!inline && thinkingLabel && width > 64 + (label.length + thinkingLabel.length) * 7 &&
        <Text style={muted} numberOfLines={1}>{thinkingLabel}</Text>}
      <Icon name="ChevronDown" size={13} color={colors.foregroundMuted} />
    </Pressable>
    {inline && <ProviderControls {...fields} inline />}
    <Modal title={picking ? t("panel.modelLabel") : t("panel.modelSettings")} open={open}
      onOpenChange={visible => { setOpen(visible); setPicking(false); }}>
      <Modal.Content contentContainerStyle={{ padding: 16, gap: 14 }}>
        {error && <Text accessibilityRole="alert" style={{ ...muted, color: colors.statusDanger }}>{error}</Text>}
        {picking ? <ModelPicker theme={theme} entries={catalog} provider={provider} model={target?.id}
          loading={loading} disabled={locked} pick={pick} back={() => setPicking(false)} /> : <>
          <SettingsCard>
            <Pressable accessibilityRole="button" accessibilityLabel={t("panel.modelLabel")}
              disabled={locked} onPress={() => setPicking(true)}
              style={({ pressed }) => ({ ...row, paddingHorizontal: 14, minHeight: 48, paddingVertical: 8,
                backgroundColor: pressed ? colors.surface2 : undefined })}>
              {provider && <ProviderIcon provider={provider} size={18} color={colors.foreground} />}
              <Text style={{ color: colors.foreground, fontSize: 14, flex: 1 }}>{label}</Text>
              <Text style={muted}>{entry?.label || provider}</Text>
              <Icon name="ChevronRight" size={16} color={colors.foregroundMuted} />
            </Pressable>
          </SettingsCard>
          <ProviderControls {...fields} />
          <View style={{ gap: 5 }}>
            {unattended(permission) && <Text style={{ ...muted, color: colors.statusWarning }}>{t("panel.unattended")}</Text>}
            {!thread && !settings?.modeId && currentMode &&
              <Text style={muted}>{t("panel.inheritPermissions")}</Text>}
            {!thread && settings?.modeId && currentMode && <Pressable accessibilityRole="button" disabled={locked}
              onPress={() => update({ modeId: undefined })} hitSlop={4}>
              <Text style={{ ...muted, color: colors.accent }}>{t("panel.resetPermissions")}</Text>
            </Pressable>}
            {(failed || details?.error || (thread && !composer)) && <Text style={muted}>{t("panel.unavailable")}</Text>}
            <View style={row}>
              <Text style={{ ...muted, flex: 1 }}>{hint}</Text>
              {!thread && (draft.model || settings) && <Pressable accessibilityRole="button" disabled={locked}
                onPress={() => void change({})} hitSlop={4}>
                <Text style={{ ...muted, color: colors.accent }}>{t("panel.reset")}</Text>
              </Pressable>}
            </View>
          </View>
        </>}
      </Modal.Content>
    </Modal>
  </View>;
}
