import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { BtwMode } from "../shared/contracts";
import { collectHistory, renderHistory, type TimelineCursorLike } from "../shared/transcript";
import type { ResponseLanguage } from "./locale";

type PaseoApi = PluginHandlerContext["paseo"];

const DEFAULT_MAX_MESSAGES = 8;
// reads at most PAGE_ROWS * MAX_PAGES rows looking for the newest messages
const PAGE_ROWS = 100;
const MAX_PAGES = 10;
const RENDER_LIMITS = {
  maxMessageChars: 1500,
  messageBudget: 12000,
  activityBudget: 20000,
  maxThoughtChars: 1500,
  maxOutputChars: 800,
};

export interface MainContext {
  /** Rendered main-session history; empty when nothing could be read or nothing changed. */
  text: string;
  /** The newest main-session position the text covers; null when unknown. */
  cursor: TimelineCursorLike | null;
  /** The text only covers what changed after the `since` cursor that was passed in. */
  incremental: boolean;
}

/**
 * Reads the main agent's history as side-question context: its newest messages plus its newest
 * steps (thinking, tool calls with output excerpts, task list). With `since`, only what changed
 * after that position. Read-only, never writes.
 */
export async function buildContext(
  paseo: PaseoApi,
  agentId: string,
  maxMessages: number = DEFAULT_MAX_MESSAGES,
  since: TimelineCursorLike | null = null,
): Promise<MainContext> {
  try {
    const handle = paseo.agents.ref(agentId);
    const wantMessages = Math.max(1, Math.floor(maxMessages));
    const history = await collectHistory((request) => handle.timeline.refetch(request), {
      pageRows: PAGE_ROWS,
      maxPages: MAX_PAGES,
      wantMessages,
      since,
    });
    const rendered = renderHistory(history.entries, {
      ...RENDER_LIMITS,
      maxMessages: wantMessages,
      hasOlder: history.hasOlder,
    });
    if (!rendered.text) {
      return { text: "", cursor: history.cursor, incremental: history.incremental };
    }
    const header = [
      history.title ? `Main session: ${history.title}` : null,
      history.status ? `Main session status: ${history.status}` : null,
    ].filter((line): line is string => line !== null);
    return {
      text: header.length > 0 ? `${header.join("\n")}\n\n${rendered.text}` : rendered.text,
      cursor: history.cursor,
      incremental: history.incremental,
    };
  } catch (error) {
    console.error("[btw] failed to read main agent timeline", error);
    return { text: "", cursor: null, incremental: false };
  }
}

/** How the question appears inside a wrapped prompt; also used to find it in the side timeline. */
export function questionBlock(question: string): string {
  return `<question>\n${question}\n</question>`;
}

export function buildPrompt(context: string, question: string, mode: BtwMode, language: ResponseLanguage): string {
  const answerIn = language.tag === "en" ? language.name : `${language.name} (${language.tag})`;
  const contextBlock = context
    ? `Here is the main session's recent history, as background context for the answer. It holds the user's messages, the agent's replies, and the agent's latest steps (its thinking, tool calls with excerpts of their output, and its task list):\n\n<context>\n${context}\n</context>\n\n`
    : "(The main session's context could not be read; answer from the question alone.)\n\n";
  const requirement =
    mode === "work"
      ? `- Do this task or answer this problem directly. You may use tools when needed, but only do what is directly related, and keep changes minimal.\n- Write the answer in ${answerIn}. Keep code, file paths, commands, and quoted text unchanged. Markdown is allowed.`
      : `- Answer this question in text only. Do not run tools, read or write files, or run commands.\n- Write the answer in ${answerIn}. Keep code, file paths, commands, and quoted text unchanged. Markdown is allowed.`;
  return `${contextBlock}The user's side-chat question:\n\n${questionBlock(question)}\n\nRequirements:\n${requirement}`;
}

/**
 * A follow-up in an open thread: what changed in the main session since the thread last read
 * it, then the question. Sends the bare question when nothing changed.
 */
export function buildFollowUpPrompt(context: MainContext, question: string): string {
  if (!context.text) return question;
  const intro = context.incremental
    ? "Here is what happened in the main session since you last saw it:"
    : "Here is the main session's recent history, refreshed for this question:";
  return `${intro}\n\n<context>\n${context.text}\n</context>\n\nThe user's side-chat question:\n\n${questionBlock(question)}`;
}
