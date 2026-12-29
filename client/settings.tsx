import { type PluginSurfaceProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { SettingsInput, SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { btwSettingsDefinition, type BtwSettings, type BtwUiLanguage, type ColorMode } from "../shared/settings";
import { MarkdownView } from "./markdown";
import { getMessages } from "./messages";

const COLOR_MODES: readonly ColorMode[] = ["default", "accent", "muted", "success", "warning", "danger"];

export function BtwSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(btwSettingsDefinition);
  const { t } = useTranslation(getMessages(settings.status === "ready" ? settings.values.uiLanguage : "auto"));
  const [idleText, setIdleText] = useState<string | null>(null);
  const [contextText, setContextText] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const values = settings.status === "ready" ? settings.values : null;
  const ready = settings.status === "ready";
  const useCustomMarkdown = values?.useCustomMarkdown ?? false;
  const uiLanguage = values?.uiLanguage ?? "auto";
  const languageOptions: readonly { value: BtwUiLanguage; label: string }[] = [
    { value: "auto", label: t("settings.uiLanguageAuto") },
    { value: "en", label: "English" },
    { value: "zh-CN", label: "简体中文" },
  ];
  const previewMarkdown = t("settings.previewMarkdown");

  useEffect(() => {
    if (ready && values) {
      setIdleText((current) => current ?? String(values.idleMinutes));
      setContextText((current) => current ?? String(values.contextMessages));
    }
  }, [ready, values]);

  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
        padding: layout.compact ? 12 : 20,
        gap: 12,
      },
      languageGroup: {
        flexDirection: "row" as const,
        borderRadius: 8,
        padding: 2,
        gap: 2,
        backgroundColor: theme.colors.surface1,
      },
      languageOption: {
        flexShrink: 1,
        justifyContent: "center" as const,
        minHeight: layout.compact ? 44 : 32,
        paddingHorizontal: layout.compact ? 8 : 12,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: "transparent",
      },
      languageOptionSelected: {
        backgroundColor: theme.colors.surface0,
        borderColor: theme.colors.border,
      },
      languageOptionText: { color: theme.colors.foregroundMuted, fontSize: 13, textAlign: "center" as const },
      languageOptionTextSelected: { color: theme.colors.foreground, fontWeight: "600" as const },
      error: { color: theme.colors.statusDanger, fontSize: layout.compact ? 12 : 13 },
      previewLabel: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 11 : 12, marginBottom: 4 },
      preview: {
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
        padding: layout.compact ? 10 : 14,
      },
    }),
    [theme, layout.compact],
  );

  const save = (patch: Partial<BtwSettings>) => {
    if (!ready || !values) return;
    void settings.save({ ...values, ...patch }, settings.revision);
  };

  const scheduleIntSave = (field: "idleMinutes" | "contextMessages", text: string, max: number) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const parsed = Number.parseInt(text, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(max, Math.max(1, parsed));
    saveTimer.current = setTimeout(() => save({ [field]: clamped }), 600);
  };

  const colorSelect = (label: string, field: "headingColor" | "boldColor" | "highlightColor") => (
    <SettingsSelect
      label={label}
      value={values?.[field] ?? "default"}
      options={COLOR_MODES.map((mode) => ({ label: t(`settings.colorModes.${mode}`), value: mode }))}
      onValueChange={(value) => save({ [field]: value })}
      disabled={!ready}
    />
  );

  return (
    <View style={styles.screen}>
      <SettingsSection title={t("settings.appearanceSection")} info={t("settings.appearanceInfo")}>
        <SettingsRow label={t("settings.uiLanguageLabel")} hint={t("settings.uiLanguageHint")}>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t("settings.uiLanguageLabel")}
            style={[styles.languageGroup, !ready && { opacity: 0.5 }]}
          >
            {languageOptions.map(({ value, label }) => {
              const selected = uiLanguage === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: !ready }}
                  disabled={!ready}
                  onPress={() => {
                    if (!selected) save({ uiLanguage: value });
                  }}
                  style={({ pressed }) => [
                    styles.languageOption,
                    selected && styles.languageOptionSelected,
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Text style={[styles.languageOptionText, selected && styles.languageOptionTextSelected]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SettingsRow>
        <SettingsSwitch
          label={t("settings.customMarkdownSwitch")}
          hint={t("settings.customMarkdownHint")}
          value={useCustomMarkdown}
          onValueChange={(value) => save({ useCustomMarkdown: value })}
          disabled={!ready}
        />
        {useCustomMarkdown ? colorSelect(t("settings.headingColor"), "headingColor") : null}
        {useCustomMarkdown ? colorSelect(t("settings.boldColor"), "boldColor") : null}
        {useCustomMarkdown ? colorSelect(t("settings.highlightColor"), "highlightColor") : null}
        {useCustomMarkdown ? (
          <View>
            <Text style={styles.previewLabel}>{t("settings.preview")}</Text>
            <View style={styles.preview}>
              <MarkdownView markdown={previewMarkdown} theme={theme} compact={layout.compact} />
            </View>
          </View>
        ) : null}
      </SettingsSection>
      <SettingsSection title={t("settings.lifecycleSection")} info={t("settings.lifecycleInfo")}>
        <SettingsSwitch
          label={t("settings.attachSwitch")}
          hint={t("settings.attachHint")}
          value={values?.attachToMain ?? true}
          onValueChange={(value) => save({ attachToMain: value })}
          disabled={!ready}
        />
        <SettingsSwitch
          label={t("settings.autoArchiveSwitch")}
          hint={t("settings.autoArchiveHint")}
          value={values?.autoArchive ?? false}
          onValueChange={(value) => save({ autoArchive: value })}
          disabled={!ready}
        />
        <SettingsInput
          label={t("settings.idleMinutesLabel")}
          hint={t("settings.idleMinutesHint")}
          initialValue={idleText ?? ""}
          onChangeText={(text) => {
            setIdleText(text);
            scheduleIntSave("idleMinutes", text, 1440);
          }}
          disabled={!ready || !(values?.autoArchive ?? false)}
        />
      </SettingsSection>
      <SettingsSection title={t("settings.contextSection")} info={t("settings.contextInfo")}>
        <SettingsInput
          label={t("settings.contextMessagesLabel")}
          hint={t("settings.contextMessagesHint", { range: "1 - 50" })}
          initialValue={contextText ?? ""}
          onChangeText={(text) => {
            setContextText(text);
            scheduleIntSave("contextMessages", text, 50);
          }}
          disabled={!ready}
        />
      </SettingsSection>
      {settings.saveError ? <Text style={styles.error}>{settings.saveError}</Text> : null}
    </View>
  );
}
