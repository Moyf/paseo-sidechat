import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { btwAsk, btwClear, btwStatus, type BtwMode, type BtwQuestion } from "./shared/contracts";
import {
  addQuestion,
  clearAllIdleTimers,
  clearQuestions,
  clearThreadQuestions,
  closeAllThreads,
  closeThread,
  ensureLoaded,
  flushSave,
  getThreadById,
  listOpenThreads,
  listQuestionsForAgent,
  openThreadAgentIds,
  runningCount,
  runningTempAgentIds,
} from "./server/store";
import { applySettings, boundApi, isAttachToMain, reapOnce, startQuestion } from "./server/runner";
import { btwSettingsDefinition } from "./shared/settings";

const MAX_RUNNING = 3;

type PaseoApi = PluginHandlerContext["paseo"];

function toQuestion(entry: {
  id: string;
  agentId: string;
  threadId: string | null;
  mode: BtwMode;
  question: string;
  status: BtwQuestion["status"];
  answer: string;
  error: string | null;
  model: string | null;
  startedAt: number;
  finishedAt: number | null;
  elapsedMs: number | null;
}): BtwQuestion {
  return {
    id: entry.id,
    agentId: entry.agentId,
    threadId: entry.threadId,
    mode: entry.mode,
    question: entry.question,
    status: entry.status,
    answer: entry.answer,
    error: entry.error,
    model: entry.model,
    startedAt: entry.startedAt,
    finishedAt: entry.finishedAt,
    elapsedMs: entry.elapsedMs,
  };
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(btwSettingsDefinition);
  const applySettingsState = (state: {
    status: string;
    values?: {
      autoArchive: boolean;
      idleMinutes: number;
      contextMessages: number;
      attachToMain: boolean;
    };
  }) => {
    applySettings(
      state.status === "ready" && state.values
        ? state.values
        : { autoArchive: false, idleMinutes: 10, contextMessages: 8, attachToMain: true },
    );
    if (state.status === "ready" && state.values && !state.values.autoArchive) {
      clearAllIdleTimers();
    }
  };
  void settings.read().then(applySettingsState).catch(() => {});
  settings.subscribe((state) => applySettingsState(state));

  // Since Paseo 0.23.0 a handler's `paseo` closes as soon as the handler returns, so
  // work that outlives the RPC must use the plugin's own connection. Older daemons may
  // not provide `server.paseo`; there the handler's `paseo` stays open.
  const backgroundPaseo = (callerPaseo: PaseoApi): PaseoApi =>
    (server as PluginServerContext & { paseo?: PaseoApi }).paseo ?? callerPaseo;

  server.handle(btwAsk, (input, { paseo }) => {
    if (runningCount() >= MAX_RUNNING) {
      // language-neutral code; the panel translates it for display
      throw new Error("SIDECHAT_TOO_MANY_RUNNING");
    }
    const entry = addQuestion(
      input.agentId,
      input.question,
      input.model ?? null,
      input.mode ?? "advice",
      input.threadId ?? null,
    );
    const background = backgroundPaseo(paseo);
    reapOnce(background);
    startQuestion(entry, background, input.locale);
    return { questionId: entry.id };
  });

  server.handle(btwStatus, async (input, { paseo }) => {
    await ensureLoaded();
    reapOnce(backgroundPaseo(paseo));
    return {
      questions: listQuestionsForAgent(input.agentId).map(toQuestion),
      openThreads: listOpenThreads(input.agentId),
    };
  });

  server.handle(btwClear, async (input, { paseo }) => {
    await ensureLoaded();
    const background = backgroundPaseo(paseo);
    let cleared: number;
    if (input.threadId) {
      // archive one thread: drop its finished questions and retire its agent
      cleared = clearThreadQuestions(input.agentId, input.threadId);
      const thread = getThreadById(input.agentId, input.threadId);
      if (thread && !thread.busy) {
        closeThread(input.agentId, thread.mode);
        void background.agents.ref(thread.id).archive().catch(() => {});
      }
    } else {
      cleared = clearQuestions(input.agentId);
      for (const threadId of closeAllThreads(input.agentId)) {
        void background.agents.ref(threadId).archive().catch(() => {});
      }
    }
    await flushSave();
    return { cleared };
  });

  return () => {
    const paseo = boundApi();
    // attached threads survive the reload on purpose (they reconnect from disk);
    // standalone threads would orphan, so archive them unless autoArchive will
    if (!isAttachToMain()) {
      const ids = [...runningTempAgentIds(), ...openThreadAgentIds()];
      for (const tempId of ids) {
        try {
          void paseo?.agents.ref(tempId).archive().catch(() => {});
        } catch {
          // plugin is shutting down; best effort only
        }
      }
    }
    void flushSave().catch(() => {});
  };
}
