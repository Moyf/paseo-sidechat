import { useTranslation, type PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, Select, SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch, Toggle } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, type ScrollView as NativeScrollView } from "react-native";
import { messages } from "./messages";
import type { Control, Mode } from "./use-provider-catalog";

type Theme = PluginAgentPanelProps["theme"];
type Choice = { value: string; label: string; description?: string };
type Choices = {
  title: string;
  value?: string;
  options: Choice[];
  disabled: boolean;
  onPick: (value: string) => void;
};
const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 10 };

function ordered(options: Choice[]) {
  const levels = ["auto", "off", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
  const ranks = options.map(o => levels.indexOf(o.value.toLowerCase().replace(/[-_ ]/g, "")));
  return options.length >= 3 && options.length <= 8 &&
    ranks.every((rank, i) => rank >= 0 && (!i || rank > ranks[i - 1]!));
}

// Each stop also works as a labelled radio button with a keyboard or screen reader.
function EffortScale({ theme: { colors }, title, value, options, disabled, onPick }: Choices & { theme: Theme }) {
  const [preview, setPreview] = useState<number>();
  const start = useRef({ x: 0, y: 0 });
  const [width, setWidth] = useState(0);
  const selected = preview ?? options.findIndex(o => o.value === value);
  const last = options.length - 1;
  const stop = (x: number) => Math.min(last, Math.max(0, Math.floor(x * options.length / width)));
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  return <SettingsCard>
    <View style={{ paddingHorizontal: 14, paddingVertical: 12, opacity: disabled ? 0.55 : 1 }}>
      <View style={row}>
        <Icon name="Brain" size={17} color={colors.foregroundMuted} />
        <Text style={{ flex: 1, fontSize: 14, color: colors.foreground }}>{title}</Text>
        <Text style={{ ...muted, fontSize: 14 }}>{options[selected]?.label ?? value}</Text>
      </View>
      <View style={{ ...row, gap: 0 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponderCapture={({ nativeEvent }) => {
          start.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
          return false;
        }}
        onMoveShouldSetResponderCapture={({ nativeEvent }) => !disabled && width > 0 &&
          Math.abs(nativeEvent.pageX - start.current.x) > Math.max(4, Math.abs(nativeEvent.pageY - start.current.y))}
        onResponderMove={event => setPreview(stop(event.nativeEvent.locationX))}
        onResponderTerminate={() => setPreview(undefined)}
        onResponderRelease={event => {
          setPreview(undefined);
          if (!disabled) onPick(options[stop(event.nativeEvent.locationX)]!.value);
        }}>
        {options.map((option, i) => (
          <Pressable accessibilityRole="radio" accessibilityLabel={option.label} key={option.value}
            accessibilityState={{ checked: option.value === value, disabled }} disabled={disabled}
            onPress={() => onPick(option.value)}
            style={{ flex: 1, height: 40, alignItems: "center", justifyContent: "center" }}>
            <View pointerEvents="none" style={{ position: "absolute", height: 3, left: i ? 0 : "50%",
              right: i === last ? "50%" : 0, backgroundColor: i < selected ? colors.accent : colors.border }} />
            {i === selected && i > 0 && <View pointerEvents="none" style={{ position: "absolute", height: 3,
              left: 0, right: "50%", backgroundColor: colors.accent }} />}
            <View pointerEvents="none" style={{ height: i === selected ? 16 : 6, width: i === selected ? 16 : 6,
              borderRadius: 9, backgroundColor: i <= selected ? colors.accent : colors.foregroundMuted }} />
          </Pressable>
        ))}
      </View>
      <View style={{ ...row, justifyContent: "space-between" }}>
        <Text style={muted}>{options[0]!.label}</Text>
        <Text style={muted}>{options[last]!.label}</Text>
      </View>
    </View>
  </SettingsCard>;
}

function ChoiceField({ theme, title, value, options, disabled, onPick }: Choices & { theme: Theme }) {
  const { colors } = theme;
  const scroll = useRef<NativeScrollView>(null);
  const [width, setWidth] = useState(0);
  const [center, setCenter] = useState(0);
  const compact = options.length > 5;
  useEffect(() => {
    if (width) scroll.current?.scrollTo({ x: Math.max(0, center - width / 2), animated: false });
  }, [width, center]);
  if (options.length > 7 || options.some(o => o.description || o.label.length > 12)) {
    return <SettingsCard>
      <SettingsSelect label={title} value={value ?? ""} options={options} disabled={disabled} onValueChange={onPick} />
    </SettingsCard>;
  }
  return <SettingsSection title={title}>
    <ScrollView horizontal ref={scroll} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ borderRadius: 11, backgroundColor: colors.surface1 }}
      contentContainerStyle={{ ...row, flexGrow: 1, gap: 2, padding: 3 }}>
      {options.map(option => {
        const checked = option.value === value;
        return <Pressable key={option.value + checked} disabled={disabled} accessibilityRole="radio"
          onLayout={checked ? e => setCenter(e.nativeEvent.layout.x + e.nativeEvent.layout.width / 2) : undefined}
          accessibilityState={{ checked, disabled }} onPress={() => onPick(option.value)}
          style={{ flexGrow: 1, borderRadius: 8, alignItems: "center", paddingVertical: 8, paddingHorizontal: compact ? 4 : 10,
            backgroundColor: checked ? colors.surface2 : undefined }}>
          <Text style={{ color: checked ? colors.foreground : colors.foregroundMuted, fontSize: compact ? 12 : 13 }}>
            {option.label}
          </Text>
        </Pressable>;
      })}
    </ScrollView>
  </SettingsSection>;
}

export type ControlProps = {
  theme: Theme;
  disabled: boolean;
  efforts: Choice[];
  thinking?: string;
  controls: Control[];
  values: Record<string, string | boolean>;
  modes: Mode[];
  modeId?: string;
  onMode: (value: string) => void;
  onThinking: (value: string) => void;
  onOption: (key: string, value: string | boolean) => void;
};

export function unattended(mode?: Mode) {
  return !!mode?.isUnattended || mode?.colorTier === "dangerous";
}

export function ProviderControls({ theme, disabled, efforts, thinking, controls, values, modes, modeId,
  onMode, onThinking, onOption, inline }: ControlProps & { inline?: boolean }) {
  const { t } = useTranslation(messages);
  const colors = theme.colors;
  const effort = { title: t("panel.effort"), options: efforts, value: thinking, disabled, onPick: onThinking };
  const modeOptions = modes.map(m => ({ value: m.id, label: m.label || m.id, description: m.description }));
  const selects = controls.filter(c => c.type === "select").map(c => {
    const props = { title: c.label, value: String(values[c.key] ?? c.defaultValue ?? ""),
      options: c.choices, disabled, onPick: (v: string) => onOption(c.key, v) };
    if (!c.choices.length) return null;
    return inline
      ? <Select key={c.key} title={c.label} icon="SlidersHorizontal" disabled={disabled} value={props.value}
          options={c.choices} onValueChange={({ value }) => props.onPick(value)} />
      : <ChoiceField key={c.key} theme={theme} {...props} />;
  });
  const switches = controls.filter(c => c.type === "toggle").map(c => {
    const value = Boolean(values[c.key] ?? c.defaultValue);
    return inline
      ? <Toggle key={c.key} title={c.label} icon={props => <Icon name={c.icon ?? "ToggleRight"} {...props} />}
          disabled={disabled} value={value} onValueChange={e => onOption(c.key, e.value)} />
      : <SettingsSwitch key={c.key} label={c.label} disabled={disabled} value={value}
          onValueChange={v => onOption(c.key, v)} />;
  });
  if (inline) return <>
    {!!efforts.length && <Select title={effort.title} icon="Brain" options={efforts}
      value={thinking ?? ""} disabled={disabled} onValueChange={({ value }) => onThinking(value)} />}
    {selects}{switches}
    {!!modes.length && <Select title={t("panel.permissions")} icon="Shield" options={modeOptions}
      value={modeId ?? ""} disabled={disabled} onValueChange={({ value }) => onMode(value)} />}
  </>;
  return <>
    {!!efforts.length && (ordered(efforts)
      ? <EffortScale theme={theme} {...effort} />
      : <ChoiceField theme={theme} {...effort} />)}
    {selects}
    {!!switches.length && <SettingsCard>{switches}</SettingsCard>}
    {!!modes.length && <SettingsSection title={t("panel.permissions")}>
      <SettingsCard>
        {modes.map(mode => {
          const checked = mode.id === modeId;
          const color = unattended(mode) ? colors.statusWarning : colors.foreground;
          return <Pressable key={mode.id} accessibilityRole="radio" accessibilityHint={mode.description}
            accessibilityState={{ checked, disabled }} disabled={disabled} onPress={() => onMode(mode.id)}
            style={({ pressed }) => ({ ...row, minHeight: 44, paddingHorizontal: 14, paddingVertical: 8,
              backgroundColor: pressed ? colors.surface2 : undefined })}>
            <Icon name={mode.icon || "Shield"} size={17} color={color} />
            <Text style={{ flex: 1, color, fontSize: 14 }}>{mode.label || mode.id}</Text>
            {checked && <Icon name="Check" size={17} color={color} />}
          </Pressable>;
        })}
      </SettingsCard>
    </SettingsSection>}
  </>;
}
