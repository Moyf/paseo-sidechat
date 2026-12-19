import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { QuestionEntry, ThreadState } from "./store";
import {
  closeThread,
  getQuestionEntry,
  getThread,
  getThreadById,
  knownThreadIds,
  scheduleSave,
  setThread,
} from "./store";
import { buildContext, buildFollowUpPrompt, buildPrompt, questionBlock } from "./context";
import { resolveResponseLanguage } from "./locale";

type PaseoApi = PluginHandlerContext["paseo"];
type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;
type TurnResult = Awaited<ReturnType<AgentHandle["waitForFinish"]>>;

const ANSWER_TIMEOUT_MS = 4 * 60_000;
const ANSWER_POLL_MS = 1000;
const TITLE_MAX = 60;
const DEFAULT_SETTINGS = {
  autoArchive: false,
  idleMinutes: 10,
  contextMessages: 8,
  attachToMain: true,
};

let boundPaseo: PaseoApi | null = null;
let reaped = false;
let activeSettings: {
  autoArchive: boolean;
  idleMinutes: number;
  contextMessages: number;
  attachToMain: boolean;
} = DEFAULT_SETTINGS;

export function applySettings(values: {
  autoArchive: boolean;
  idleMinutes: number;
  contextMessages: number;
  attachToMain: boolean;
}): void {
  activeSettings = values;
}

export function isAttachToMain(): boolean {
  return activeSettings.attachToMain;
}

export function boundApi(): PaseoApi | null {
  return boundPaseo;
}

function truncateQuestion(question: string): string {
  const oneLine = question.replace(/\s+/g, " ").trim();
  return oneLine.length <= TITLE_MAX ? oneLine : `${oneLine.slice(0, TITLE_MAX)}…`;
}

async function pollAnswer(handle: AgentHandle, entry: QuestionEntry): Promise<void> {
  try {
    const page = await handle.timeline.refetch({ direction: "tail", limit: 60 });
    const items = page.entries.map((timelineEntry) => timelineEntry.item);
    // attribute assistant text to this question: everything after its own user
    // message, stopping at the next one (a steered question takes over there).
    // Prompts that carry main-session context hold the question in a <question> block.
    const block = questionBlock(entry.question);
    let anchor = -1;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type === "user_message" && (item.text === entry.question || item.text.includes(block))) anchor = i;
    }
    if (anchor === -1) {
      // fall back to the last user message
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (items[i].type === "user_message") {
          anchor = i;
          break;
        }
      }
    }
    const texts: string[] = [];
    for (let i = anchor + 1; i < items.length; i += 1) {
      const item = items[i];
      if (item.type === "user_message") break;
      if (item.type === "assistant_message") texts.push(item.text);
    }
    entry.answer = texts.join("\n\n");
  } catch {
    // transient refetch failures are fine; the next tick retries
  }
}

async function pickPlanMode(paseo: PaseoApi, provider: string): Promise<string | undefined> {
  try {
    const result = await paseo.providers.listModes(provider);
    const modes = result.modes ?? [];
    const plan = modes.find(
      (mode) => /plan|read/i.test(mode.id) || /plan|read/i.test(mode.label),
    );
    return plan?.id;
  } catch {
    return undefined;
  }
}

async function archiveTemp(paseo: PaseoApi, tempId: string): Promise<void> {
  try {
    await paseo.agents.ref(tempId).archive();
    console.log(`[btw] temp agent ${tempId} archived`);
  } catch (error) {
    console.error("[btw] failed to archive temp agent", tempId, error);
  }
}

/** Archives leftover [btw] temp agents from a previous run that no known thread claims. */
async function reapStaleThreads(paseo: PaseoApi): Promise<void> {
  try {
    const known = knownThreadIds();
    const listing = await paseo.agents.list();
    for (const entry of listing.entries) {
      const labels = entry.agent.labels as Record<string, string> | undefined;
      if (labels?.btw === "side-question" && !known.has(entry.agent.id)) {
        await archiveTemp(paseo, entry.agent.id);
      }
    }
  } catch (error) {
    console.error("[btw] stale thread reaper failed", error);
  }
}

/** Runs the leftover sweep once per process; safe to call from any handler. */
export function reapOnce(paseo: PaseoApi): void {
  if (reaped) return;
  reaped = true;
  void reapStaleThreads(paseo);
}

export function startQuestion(entry: QuestionEntry, paseo: PaseoApi, locale?: string): void {
  boundPaseo = paseo;
  void runQuestion(entry, paseo, locale).catch((error) => {
    console.error("[btw] question runner crashed", entry.id, error);
    entry.status = "error";
    entry.error = error instanceof Error ? error.message : String(error);
    entry.finishedAt = Date.now();
    entry.elapsedMs = entry.finishedAt - entry.startedAt;
  });
}

async function runQuestion(entry: QuestionEntry, paseo: PaseoApi, locale?: string): Promise<void> {
  entry.status = "running";
  try {
    const mainRef = await paseo.agents.ref(entry.agentId).refresh();
    if (!mainRef) {
      throw new Error("SIDECHAT_MAIN_GONE");
    }
    const main = mainRef.agent;
    if (!main.workspaceId) {
      throw new Error("SIDECHAT_NO_WORKSPACE");
    }
    const provider = main.provider;
    const model = entry.requestedModel ?? main.model ?? "";
    entry.model = model || null;

    if (entry.threadTarget) {
      const thread = getThreadById(entry.agentId, entry.threadTarget);
      if (!thread) {
        throw new Error("SIDECHAT_THREAD_GONE");
      }
      entry.mode = thread.mode;
      entry.model = thread.model || null;
      if (thread.busy) {
        await steerThread(paseo, thread, entry);
      } else {
        await continueThread(paseo, thread, entry);
      }
    } else {
      const existing = getThread(entry.agentId, entry.mode);
      if (existing && existing.busy) {
        // a turn is running: steer the side agent instead of queueing
        await steerThread(paseo, existing, entry);
      } else {
        const reusable =
          existing &&
          existing.provider === provider &&
          existing.model === (model || "");
        if (existing && reusable) {
          await continueThread(paseo, existing, entry);
        } else {
          if (existing) {
            closeThread(entry.agentId, entry.mode);
            await archiveTemp(paseo, existing.id);
          }
          await startThread(paseo, main.workspaceId, provider, model, main.currentModeId ?? null, entry, locale);
        }
      }
    }
  } catch (error) {
    entry.status = "error";
    entry.error = error instanceof Error ? error.message : String(error);
    const thread = entry.agentId ? getThread(entry.agentId, entry.mode) : undefined;
    if (thread && thread.id === entry.threadId) {
      closeThread(entry.agentId, entry.mode);
      await archiveTemp(paseo, thread.id);
    } else if (entry.tempAgentId) {
      await archiveTemp(paseo, entry.tempAgentId);
    }
  } finally {
    entry.finishedAt = Date.now();
    entry.elapsedMs = entry.finishedAt - entry.startedAt;
    scheduleSave();
  }
}

/**
 * The text a follow-up sends: what changed in the main session since the thread last read it,
 * then the question. A thread without a saved position gets the full recent history.
 */
async function followUpPrompt(paseo: PaseoApi, thread: ThreadState, entry: QuestionEntry): Promise<string> {
  const context = await buildContext(paseo, thread.agentId, activeSettings.contextMessages, thread.contextCursor);
  if (context.cursor) {
    thread.contextCursor = context.cursor;
    scheduleSave();
  }
  return buildFollowUpPrompt(context, entry.question);
}

/** Follow-up: the thread's temp agent keeps its own Q&A history; send the question with what changed since. */
async function continueThread(paseo: PaseoApi, thread: ThreadState, entry: QuestionEntry): Promise<void> {
  thread.busy = true;
  thread.turnEntryId = entry.id;
  if (thread.archiveTimer) {
    clearTimeout(thread.archiveTimer);
    thread.archiveTimer = null;
  }
  entry.threadId = thread.id;
  entry.tempAgentId = thread.id;
  const handle = paseo.agents.ref(thread.id);
  try {
    const prompt = await followUpPrompt(paseo, thread, entry);
    console.log(`[btw] follow-up ${entry.id} in thread ${thread.id}`);
    await settleTurn(handle.run(prompt, { timeoutMs: ANSWER_TIMEOUT_MS }), handle, entry);
  } catch (error) {
    // the temp agent may be gone (archived by user, closed with daemon, ...)
    entry.status = "error";
    entry.error = error instanceof Error ? error.message : String(error);
    closeThread(thread.agentId, thread.mode);
    await archiveTemp(paseo, thread.id);
  } finally {
    thread.busy = false;
    scheduleSave();
  }
  if (entry.status === "error") {
    return;
  }
  scheduleIdleArchive(thread, paseo);
}

/**
 * Mid-turn follow-up: steer the running side agent instead of queueing.
 * The question that owned the turn freezes with the answer generated so far;
 * the new question takes over and resolves when the extended turn finishes.
 */
async function steerThread(paseo: PaseoApi, thread: ThreadState, entry: QuestionEntry): Promise<void> {
  const owner = thread.turnEntryId ? getQuestionEntry(thread.turnEntryId) : undefined;
  if (owner && (owner.status === "running" || owner.status === "pending")) {
    owner.status = "done";
    owner.finishedAt = Date.now();
    owner.elapsedMs = owner.finishedAt - owner.startedAt;
    scheduleSave();
  }
  if (thread.archiveTimer) {
    clearTimeout(thread.archiveTimer);
    thread.archiveTimer = null;
  }
  entry.threadId = thread.id;
  entry.tempAgentId = thread.id;
  thread.turnEntryId = entry.id;
  const handle = paseo.agents.ref(thread.id);
  try {
    const prompt = await followUpPrompt(paseo, thread, entry);
    console.log(`[btw] steer ${entry.id} into thread ${thread.id}`);
    await handle.send(prompt, { activeTurnBehavior: "steer" });
  } catch (error) {
    entry.status = "error";
    entry.error = error instanceof Error ? error.message : String(error);
    closeThread(thread.agentId, thread.mode);
    await archiveTemp(paseo, thread.id);
    scheduleSave();
    return;
  }
  entry.status = "running";
  scheduleSave();
  try {
    await settleTurn(handle.waitForFinish(ANSWER_TIMEOUT_MS), handle, entry);
  } catch (error) {
    // the temp agent may be gone (archived by user, closed with daemon, ...)
    entry.status = "error";
    entry.error = error instanceof Error ? error.message : String(error);
    closeThread(thread.agentId, thread.mode);
    await archiveTemp(paseo, thread.id);
  } finally {
    thread.busy = false;
    scheduleSave();
  }
  if (entry.status === "error") {
    return;
  }
  scheduleIdleArchive(thread, paseo);
}

async function startThread(
  paseo: PaseoApi,
  workspaceId: string,
  provider: string,
  model: string,
  mainModeId: string | null,
  entry: QuestionEntry,
  locale?: string,
): Promise<void> {
  const work = entry.mode === "work";
  const context = await buildContext(paseo, entry.agentId, activeSettings.contextMessages);
  const prompt = buildPrompt(context.text, entry.question, entry.mode, resolveResponseLanguage(locale));
  const modeId = work ? mainModeId ?? undefined : await pickPlanMode(paseo, provider);
  const prefix = work ? "[btw·干活]" : "[btw]";

  const handle = await paseo.workspaces.ref(workspaceId).agents.create({
    config: {
      provider: model ? `${provider}/${model}` : provider,
      ...(modeId ? { modeId } : {}),
    },
    title: `${prefix} ${truncateQuestion(entry.question)}`,
    prompt,
    labels: { btw: "side-question" },
    ...(activeSettings.attachToMain ? { parent: entry.agentId } : {}),
  });
  entry.tempAgentId = handle.id;
  entry.threadId = handle.id;

  const thread: ThreadState = {
    id: handle.id,
    agentId: entry.agentId,
    provider,
    model: model || "",
    mode: entry.mode,
    firstQuestion: entry.question,
    busy: true,
    turnEntryId: entry.id,
    archiveTimer: null,
    contextCursor: context.cursor,
  };
  setThread(thread);
  console.log(`[btw] ${work ? "work" : "advice"} thread ${handle.id} created for question ${entry.id}`);

  try {
    await settleTurn(handle.waitForFinish(ANSWER_TIMEOUT_MS), handle, entry);
  } finally {
    thread.busy = false;
    scheduleSave();
  }
  if (entry.status === "error") {
    closeThread(entry.agentId, entry.mode);
    await archiveTemp(paseo, handle.id);
    return;
  }
  scheduleIdleArchive(thread, paseo);
}

async function settleTurn(turn: Promise<TurnResult>, handle: AgentHandle, entry: QuestionEntry): Promise<void> {
  const pollTimer = setInterval(() => {
    void pollAnswer(handle, entry);
  }, ANSWER_POLL_MS);
  let result: TurnResult;
  try {
    result = await turn;
  } finally {
    clearInterval(pollTimer);
  }
  if (result.status === "idle") {
    if (result.lastMessage && result.lastMessage.trim().length > 0) {
      entry.answer = result.lastMessage;
    }
    entry.status = "done";
  } else if (result.status === "permission") {
    entry.status = "error";
    // language-neutral codes; the panel translates them for display
    entry.error = entry.mode === "work" ? "SIDECHAT_PERMISSION_WORK" : "SIDECHAT_PERMISSION_ADVICE";
  } else if (result.status === "timeout") {
    entry.status = "error";
    entry.error = "SIDECHAT_TIMEOUT";
  } else {
    entry.status = "error";
    entry.error = result.error ?? `SIDECHAT_ABNORMAL_END::${result.status}`;
  }
  scheduleSave();
}

function scheduleIdleArchive(thread: ThreadState, paseo: PaseoApi): void {
  if (!activeSettings.autoArchive) return;
  const delayMs = activeSettings.idleMinutes * 60_000;
  if (thread.archiveTimer) clearTimeout(thread.archiveTimer);
  thread.archiveTimer = setTimeout(() => {
    thread.archiveTimer = null;
    const current = getThread(thread.agentId, thread.mode);
    if (current && current.id === thread.id && !current.busy) {
      closeThread(thread.agentId, thread.mode);
      void archiveTemp(paseo, thread.id);
      console.log(`[btw] thread ${thread.id} archived after ${activeSettings.idleMinutes}m idle`);
    }
  }, delayMs);
}
