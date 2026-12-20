import { useTranslation, type PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { Icon, ProviderIcon, SettingsCard, SettingsSection, TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { messages } from "./messages";
import type { Model, Provider } from "./use-provider-catalog";

type Props = {
  theme: PluginAgentPanelProps["theme"];
  entries: Provider[];
  provider?: string;
  model?: string;
  disabled: boolean;
  loading: boolean;
  back: () => void;
  pick: (provider: string, model: Model) => void;
};

export function ModelPicker({ theme, entries, provider, model, disabled, loading, back, pick }: Props) {
  const { t } = useTranslation(messages);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const colors = theme.colors;
  const line = { color: colors.foreground, fontSize: 14 };
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 10 };
  const query = search.trim().toLowerCase();
  const groups = entries.map(entry => {
    const models = (entry.models ?? []).filter(m => m.isSelectable !== false);
    const matches = (m?: Model) => {
      const text = [entry.provider, entry.label, m?.id, m?.label, ...(m?.aliases ?? [])].join(" ").toLowerCase();
      return query.split(/\s+/).every(word => text.includes(word));
    };
    const defaults = (entry.shownModels ?? []).flatMap(id => models.filter(m => m.id === id));
    const primary = defaults.length ? defaults : models.filter(m => !m.legacy);
    const all = [...primary, ...models.filter(m => !primary.includes(m))];
    const folded = primary.length > 0 && !query && !expanded.includes(entry.provider);
    const visible = (folded ? primary : all).filter(matches);
    return { entry, visible, empty: !models.length && matches(), more: folded && primary.length < all.length };
  }).filter(group => group.visible.length || group.empty);

  return <>
    <View style={row}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("panel.back")} onPress={back} hitSlop={8}>
        <Icon name="ArrowLeft" color={colors.foreground} size={18} />
      </Pressable>
      <View style={{ ...row, flex: 1, backgroundColor: colors.surface1, paddingHorizontal: 12, borderRadius: 12 }}>
        <Icon name="Search" color={colors.foregroundMuted} size={16} />
        <TextInput value={search} onChangeText={setSearch} autoCorrect={false} autoCapitalize="none"
          placeholder={t("panel.modelSearchPlaceholder")} placeholderTextColor={colors.foregroundMuted}
          style={{ ...line, flex: 1, paddingVertical: 10 }} />
      </View>
    </View>
    {groups.map(({ entry, visible, empty, more }) => (
      <SettingsSection key={entry.provider} title={entry.label || entry.provider}>
        <SettingsCard>
          {empty && <Text style={{ color: colors.foregroundMuted, fontSize: 13, padding: 14 }}>
            {loading ? "…" : t("panel.noModels")}
          </Text>}
          {visible.map(item => {
            const active = provider === entry.provider && item.id === model;
            return <Pressable key={item.id} disabled={disabled} accessibilityRole="radio"
              accessibilityState={{ checked: active, disabled }} onPress={() => pick(entry.provider, item)}
              style={({ pressed }) => ({ ...row, paddingHorizontal: 14, minHeight: 44, paddingVertical: 8,
                backgroundColor: pressed ? colors.surface2 : undefined })}>
              <ProviderIcon provider={entry.provider} size={17} color={colors.foreground} />
              <Text style={{ ...line, flex: 1 }}>{item.label || item.id}</Text>
              {active && <Icon name="Check" size={17} color={colors.accent} />}
            </Pressable>;
          })}
          {!!more && <Pressable accessibilityRole="button" onPress={() => setExpanded([...expanded, entry.provider])}
            style={{ ...row, paddingHorizontal: 14, minHeight: 42 }}>
            <Icon name="ChevronDown" size={17} color={colors.foregroundMuted} />
            <Text style={{ ...line, color: colors.foregroundMuted }}>{t("panel.moreModels")}</Text>
          </Pressable>}
        </SettingsCard>
      </SettingsSection>
    ))}
    {!groups.length && <Text style={{ ...line, color: colors.foregroundMuted }}>
      {loading ? "…" : t("panel.modelNoResults")}
    </Text>}
  </>;
}
