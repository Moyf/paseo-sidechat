import type { PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { useAgent, useRpc, useSettings, useTabState, useTranslation } from "@getpaseo/plugin/client";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { z } from "zod";
import { btwAsk, btwClear, btwStatus, btwModeSchema, type BtwMode, type BtwQuestion } from "../shared/contracts";
import { btwSettingsDefinition } from "../shared/settings";
import { MarkdownView } from "./markdown";
import { messages } from "./messages";
import { ModelSettings, type Draft } from "./model-settings";

const panelStateSchema = z.object({
  replyTarget: z.string().nullable(),
  askMode: btwModeSchema,
});

type PanelState = z.infer<typeof panelStateSchema>;

const PANEL_STATE_DEFAULT: PanelState = {
  replyTarget: null,
  askMode: "advice",
};

function formatElapsed(startedAt: number, finishedAt: number | null, now: number): number {
  const end = finishedAt ?? now;
  return Math.max(0, Math.floor((end - startedAt) / 1000));
}

export function BtwPanel({ theme, layout, params, navigation, tab }: PluginAgentPanelProps) {
  const agentId = params.agentId;
  const askRpc = useRpc(btwAsk);
  const statusRpc = useRpc(btwStatus);
  const clearRpc = useRpc(btwClear);
  const { t, locale } = useTranslation(messages);
  const settings = useSettings(btwSettingsDefinition);
  const useCustomMarkdown = settings.status === "ready" && settings.values.useCustomMarkdown;

  const agent = useAgent(agentId, (value) => ({
    title: value.title,
    provider: value.provider,
    model: value.model,
  }));

  const [questions, setQuestions] = useState<BtwQuestion[]>([]);
  const [input, setInput] = useState("");
  const [focused, setFocused] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<BtwMode, Draft>>>({});
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openThreads, setOpenThreads] = useState<Array<{ id: string; mode: BtwMode; provider?: string; model: string | null; firstQuestion: string }>>([]);
  const [now, setNow] = useState(() => Date.now());
  const scrollRef = useRef<ScrollView>(null);

  const [tabState, setTabState] = useTabState(tab, panelStateSchema, PANEL_STATE_DEFAULT);
  const { replyTarget, askMode } = tabState;
  const lane = openThreads.find(thread => replyTarget ? thread.id === replyTarget : thread.mode === askMode);
  const draft = drafts[askMode] ?? {};

  const canSend = ready && !saving && input.trim().length > 0;
  const hasActive = questions.some((q) => q.status === "pending" || q.status === "running");

  const refresh = useCallback(async () => {
    try {
      const result = await statusRpc({ agentId });
      setQuestions(result.questions);
      setOpenThreads(result.openThreads);
      setReady(true);
    } catch {
      // daemon or plugin restarting; the next poll retries
    }
  }, [statusRpc, agentId]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), hasActive ? 400 : 4000);
    return () => clearInterval(timer);
  }, [refresh, hasActive]);

  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasActive]);

  useEffect(() => {
    if (ready && replyTarget && !openThreads.some((thread) => thread.id === replyTarget)) {
      setTabState({ ...tabState, replyTarget: null });
    }
  }, [ready, openThreads, replyTarget, tabState, setTabState]);

  useEffect(() => {
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [questions.length, hasActive]);

  const styles = useMemo(() => {
    const pad = layout.compact ? 10 : 14;
    return {
      screen: { flex: 1, backgroundColor: theme.colors.surface0 },
      header: {
        paddingHorizontal: pad,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderColor: theme.colors.border,
        gap: 2,
      },
      headerTitle: { color: theme.colors.foreground, fontSize: layout.compact ? 14 : 15, fontWeight: "700" as const },
      headerSubtitle: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 11 : 12 },
      list: { flex: 1, paddingHorizontal: pad },
      item: { paddingVertical: 10, borderBottomWidth: 1, borderColor: theme.colors.border, gap: 4 },
      questionText: {
        color: theme.colors.foregroundMuted,
        fontSize: layout.compact ? 13 : 14,
        borderLeftWidth: 3,
        borderLeftColor: theme.colors.accent,
        paddingLeft: 8,
        paddingVertical: 2,
        gap: 2,
      },
      statusText: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 11 : 12 },
      errorText: { color: theme.colors.statusDanger, fontSize: layout.compact ? 12 : 13 },
      metaText: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 10 : 11 },
      threadDivider: {
        color: theme.colors.foregroundMuted,
        fontSize: layout.compact ? 10 : 11,
        marginTop: 10,
        textAlign: "center" as const,
      },
      metaRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
      },
      openThreadText: { color: theme.colors.accent, fontSize: layout.compact ? 10 : 11 },
      replyActiveText: { fontWeight: "700" as const },
      metaActions: { flexDirection: "row" as const, alignItems: "center" as const, gap: 10 },
      headerTarget: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 10 : 11 },
      headerTargetActive: { color: theme.colors.accent, fontSize: layout.compact ? 10 : 11 },
      targetRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      targetChip: { flexShrink: 1, minWidth: 0, paddingHorizontal: 4, paddingVertical: 4 },
      footer: { paddingHorizontal: pad, paddingTop: 6, paddingBottom: 10, gap: 5 },
      liveStrip: {
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
        padding: 8,
        gap: 3,
      },
      liveQuestion: {
        color: theme.colors.foregroundMuted,
        fontSize: layout.compact ? 11 : 12,
        fontWeight: "700" as const,
      },
      liveAnswer: { color: theme.colors.foreground, fontSize: layout.compact ? 12 : 13 },
      liveStatus: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 11 : 12 },
      inputRow: {
        borderRadius: 16,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        padding: 8,
        gap: 6,
      },
      input: {
        outlineWidth: 0,
        minHeight: 38,
        maxHeight: 110,
        color: theme.colors.foreground,
        paddingHorizontal: 5,
        paddingVertical: 4,
        textAlignVertical: "top" as const,
        fontSize: layout.compact ? 13 : 14,
      },
      modelRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6 },
      sendButton: {
        backgroundColor: theme.colors.accent,
        borderRadius: 16,
        width: 32,
        height: 32,
        alignItems: "center" as const,
        justifyContent: "center" as const,
      },
      clearButton: { flexDirection: "row" as const, alignItems: "center" as const, gap: 4, padding: 4 },
      clearButtonText: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 11 : 12 },
      modeSwitch: {
        flexDirection: "row" as const,
        borderRadius: 9,
        backgroundColor: theme.colors.surface0,
        padding: 2,
      },
      modeOption: { paddingHorizontal: 7, paddingVertical: 5, borderRadius: 7 },
      modeOptionActive: { backgroundColor: theme.colors.surface2 },
      modeOptionText: { color: theme.colors.foregroundMuted, fontSize: layout.compact ? 11 : 12 },
      modeOptionTextActive: { color: theme.colors.foreground, fontWeight: "600" as const },
    };
  }, [theme, layout.compact]);

  /**
   * The daemon raises language-neutral SIDECHAT_* error codes (optionally
   * `CODE::detail`); translate them here and pass other errors through.
   */
  const describeError = useCallback(
    (raw: string): string => {
      if (raw.includes("workspace routing discovery failed")) return t("errors.routing");
      const idx = raw.indexOf("::");
      const code = idx === -1 ? raw : raw.slice(0, idx);
      const detail = idx === -1 ? "" : raw.slice(idx + 2);
      switch (code) {
        case "SIDECHAT_INVALID_PROVIDER":
          return t("errors.invalidProvider");
        case "SIDECHAT_NO_MODEL":
          return t("panel.noModels");
        case "SIDECHAT_INVALID_OPTION":
          return t("errors.invalidOption");
        case "SIDECHAT_INVALID_MODE":
          return t("errors.invalidMode");
        case "SIDECHAT_MODE_STALE":
          return t("errors.modeStale");
        case "SIDECHAT_TOO_MANY_RUNNING":
          return t("errors.tooManyRunning");
        case "SIDECHAT_MAIN_GONE":
          return t("errors.mainGone");
        case "SIDECHAT_NO_WORKSPACE":
          return t("errors.noWorkspace");
        case "SIDECHAT_THREAD_GONE":
          return t("errors.threadGone");
        case "SIDECHAT_PERMISSION_WORK":
          return t("errors.permissionWork");
        case "SIDECHAT_PERMISSION_ADVICE":
          return t("errors.permissionAdvice");
        case "SIDECHAT_TIMEOUT":
          return t("errors.timeout");
        case "SIDECHAT_ABNORMAL_END":
          return t("errors.abnormalEnd", { detail });
        default:
          return raw;
      }
    },
    [t],
  );

  const submit = useCallback(async () => {
    const question = input.trim();
    if (!question || saving || !ready) return;
    setInput("");
    setAskError(null);
    try {
      await askRpc({
        agentId,
        question,
        model: lane ? undefined : draft.model,
        settings: lane ? undefined : draft.settings,
        mode: askMode,
        threadId: lane?.id,
        locale,
      });
      if (!lane) setDrafts(prev => ({ ...prev, [askMode]: undefined }));
      await refresh();
    } catch (error) {
      setAskError(error instanceof Error ? error.message : String(error));
      setInput(question);
    }
  }, [input, askRpc, agentId, lane, draft, askMode, locale, refresh, ready, saving]);

  const clear = useCallback(async () => {
    const targetThreadId =
      replyTarget ?? openThreads.find((thread) => thread.mode === askMode)?.id ?? null;
    if (!targetThreadId) return;
    setAskError(null);
    if (replyTarget === targetThreadId) setTabState({ ...tabState, replyTarget: null });
    try {
      await clearRpc({ agentId, threadId: targetThreadId });
      await refresh();
    } catch (error) {
      setAskError(error instanceof Error ? error.message : String(error));
    }
  }, [clearRpc, agentId, refresh, replyTarget, askMode, openThreads, tabState, setTabState]);

  const agentTitle = agent?.title ?? agentId;
  const providerLabel = agent ? `${agent.provider}${agent.model ? ` / ${agent.model}` : ""}` : "";
  const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);
  const activeQuestion = [...questions]
    .reverse()
    .find((q) => q.status === "pending" || q.status === "running");
  // target/active reflect the thread's latest turn so shared-thread rows stay consistent
  const replyTargetEntry = replyTarget
    ? [...questions].reverse().find((q) => q.threadId === replyTarget)
    : null;
  const replyActiveId = replyTargetEntry?.id ?? null;
  // thread action buttons render only on each thread's latest turn
  const lastIdByThread = new Map<string, string>();
  for (const q of questions) {
    if (q.threadId) lastIdByThread.set(q.threadId, q.id);
  }
  let targetLine: string;
  if (replyTarget) {
    targetLine = t("panel.targetReply", { question: clip(replyTargetEntry?.question ?? "", 26) });
  } else if (!lane) {
    targetLine = t("panel.targetNew");
  } else {
    targetLine = t("panel.targetContinue", { question: clip(lane.firstQuestion, 26) });
  }

  return (
    <View style={styles.screen}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("panel.openMainA11y", { title: agentTitle })}
        disabled={!navigation}
        onPress={() => navigation?.openAgent({ agentId })}
        style={styles.header}
      >
        <Text style={styles.headerTitle}>
          {t("panel.headerPrefix")} · {agentTitle}
          {navigation ? " ↗" : ""}
        </Text>
        <Text style={styles.headerSubtitle}>{providerLabel || "…"}</Text>
      </Pressable>

      <ScrollView
        ref={scrollRef}
        style={styles.list}
        contentContainerStyle={{ paddingBottom: 8, paddingTop: hasActive || questions.length > 0 ? 4 : 14 }}
      >
        {questions.length === 0 ? (
          <Text style={styles.statusText}>
            {t("panel.emptyState")}
          </Text>
        ) : (
          questions.map((question, index) => (
            <View key={question.id} style={styles.item}>
              {index > 0 &&
              question.threadId &&
              questions[index - 1].threadId !== question.threadId ? (
                <Text style={styles.threadDivider}>{t("panel.threadDivider")}</Text>
              ) : null}
              <Text style={styles.questionText}>{question.question}</Text>
              {question.status === "pending" ? (
                <Text style={styles.statusText}>{t("panel.queued")}</Text>
              ) : question.status === "running" ? (
                <Text style={styles.statusText}>
                  {t("panel.thinking", { seconds: formatElapsed(question.startedAt, question.finishedAt, now) })}
                </Text>
              ) : question.status === "error" ? (
                <Text style={styles.errorText}>{t("panel.errorPrefix")}{describeError(question.error ?? "?")}</Text>
              ) : null}
              {question.answer.length > 0 ? (
                useCustomMarkdown ? (
                  <MarkdownView markdown={question.answer} theme={theme} compact={layout.compact} />
                ) : (
                  <Markdown>{question.answer}</Markdown>
                )
              ) : null}
              <View style={styles.metaRow}>
                <Text style={styles.metaText}>
                  {question.mode === "work" ? `${t("panel.workBadge")} · ` : ""}
                  {question.model ?? "?"}
                  {question.elapsedMs != null ? ` · ${(question.elapsedMs / 1000).toFixed(1)}s` : ""}
                </Text>
                {question.status === "error" && (question.error?.includes("workspace routing discovery failed") ||
                  question.error === "SIDECHAT_INVALID_MODE" || question.error === "SIDECHAT_MODE_STALE") ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={input.length > 0}
                    onPress={() => {
                      setTabState({ ...tabState, replyTarget: null, askMode: question.mode });
                      setInput(question.question);
                    }}
                  >
                    <Text style={input.length ? styles.metaText : styles.openThreadText}>{t("panel.refill")}</Text>
                  </Pressable>
                ) : question.threadId && lastIdByThread.get(question.threadId) === question.id ? (
                  <View style={styles.metaActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("panel.replyA11y")}
                      onPress={() => {
                        setTabState({
                          ...tabState,
                          replyTarget: question.threadId ?? null,
                          askMode: question.mode,
                        });
                      }}
                    >
                      <Text
                        style={[
                          styles.openThreadText,
                          replyActiveId === question.id && styles.replyActiveText,
                        ]}
                      >
                        {replyActiveId === question.id ? t("panel.replyActive") : t("panel.reply")}
                      </Text>
                    </Pressable>
                    {navigation ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t("panel.openThreadA11y")}
                        onPress={() => {
                          if (question.threadId) {
                            navigation.openAgent({ agentId: question.threadId });
                          }
                        }}
                      >
                        <Text style={styles.openThreadText}>{t("panel.openThread")}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <View style={styles.footer}>
        {activeQuestion ? (
          <View style={styles.liveStrip}>
            <Text style={styles.liveQuestion} numberOfLines={1}>
              {clip(activeQuestion.question, 80)}
            </Text>
            {activeQuestion.answer.trim().length > 0 ? (
              <Text style={styles.liveAnswer} numberOfLines={3}>
                {activeQuestion.answer}
              </Text>
            ) : (
              <Text style={styles.liveStatus}>
                {activeQuestion.status === "pending"
                  ? t("panel.queued")
                  : t("panel.thinking", {
                      seconds: formatElapsed(activeQuestion.startedAt, activeQuestion.finishedAt, now),
                    })}
              </Text>
            )}
          </View>
        ) : null}
        <View style={styles.targetRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("panel.targetResetA11y")}
            disabled={!replyTarget}
            onPress={() => setTabState({ ...tabState, replyTarget: null })}
            style={styles.targetChip}
          >
            <Text numberOfLines={1} style={replyTarget ? styles.headerTargetActive : styles.headerTarget}>
              {targetLine}
              {replyTarget ? " ✕" : ""}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("panel.clearA11y")}
            style={[styles.clearButton, !lane && { opacity: 0.45 }]}
            disabled={!lane}
            onPress={() => void clear()}
          >
            <Icon name="Archive" size={13} color={theme.colors.foregroundMuted} />
            <Text style={styles.clearButtonText}>{t("panel.clear")}</Text>
          </Pressable>
        </View>
        <View style={[styles.inputRow, focused && { borderColor: theme.colors.foregroundMuted }]}>
          <TextInput
            style={styles.input}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            value={input}
            onChangeText={setInput}
            placeholder={t("panel.inputPlaceholder")}
            placeholderTextColor={theme.colors.foregroundMuted}
            multiline
            onKeyPress={(event) => {
              const nativeEvent = event.nativeEvent as { key?: string; isComposing?: boolean };
              if (nativeEvent.key !== "Enter" || nativeEvent.isComposing) return;
              const shiftKey = (event as unknown as { shiftKey?: boolean }).shiftKey === true;
              if (shiftKey) return;
              event.preventDefault?.();
              void submit();
            }}
          />
          <View style={styles.modelRow}>
            <View style={styles.modeSwitch}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("panel.modeAskA11y")}
                style={[styles.modeOption, (lane?.mode ?? askMode) === "advice" && styles.modeOptionActive]}
                onPress={() => setTabState({ ...tabState, replyTarget: null, askMode: "advice" })}
              >
                <Text style={[styles.modeOptionText, (lane?.mode ?? askMode) === "advice" && styles.modeOptionTextActive]}>
                  {t("panel.modeAsk")}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("panel.modeWorkA11y")}
                style={[styles.modeOption, (lane?.mode ?? askMode) === "work" && styles.modeOptionActive]}
                onPress={() => setTabState({ ...tabState, replyTarget: null, askMode: "work" })}
              >
                <Text style={[styles.modeOptionText, (lane?.mode ?? askMode) === "work" && styles.modeOptionTextActive]}>
                  {t("panel.modeWork")}
                </Text>
              </Pressable>
            </View>
            {ready ? <ModelSettings
              key={lane?.id ?? agentId + askMode}
              theme={theme}
              agentId={agentId}
              thread={lane}
              draft={draft}
              setDraft={next => setDrafts(prev => ({ ...prev, [askMode]: next }))}
              saving={saving}
              setSaving={setSaving}
              busy={questions.some(q => q.mode === (lane?.mode ?? askMode) && (q.status === "pending" || q.status === "running"))}
            /> : <View style={{ flex: 1 }} />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("panel.sendA11y")}
              accessibilityHint={hasActive ? t("panel.steer") : undefined}
              style={[styles.sendButton, !canSend && { backgroundColor: theme.colors.surface2 }]}
              disabled={!canSend}
              onPress={() => void submit()}
            >
              <Icon name="ArrowUp" size={19} color={canSend ? theme.colors.accentForeground : theme.colors.foregroundMuted} />
            </Pressable>
          </View>
        </View>

        {askError ? <Text style={styles.errorText}>{describeError(askError)}</Text> : null}
      </View>
    </View>
  );
}
