/**
 * Unattended runs: a session's conversations played through the model, each from a fresh history, every tool call
 * through the guard; and the run log, one line per `run` or `session`, saying when each started and ended, so the
 * calls of a batch can be found again by time.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Session } from './agent.js';
import { chatTurn, type CallModel, type ModelMessage } from './llm.js';
import type { StepResult } from './runner.js';
import type { LlmTool } from './surface.js';

export interface SessionDeps {
  systemPrompt: string;
  callModel: CallModel;
  tools: LlmTool[];
  execute: (tool: string, args: Record<string, unknown>) => Promise<StepResult>;
  log?: (line: string) => void;
}

export interface ConversationResult {
  from: string;
  calls: StepResult[];
  replies: string[];
}

/** Each conversation on its own history: what one customer said never reaches the next. */
export async function playSession(session: Session, deps: SessionDeps): Promise<ConversationResult[]> {
  const log = deps.log ?? (() => {});
  const out: ConversationResult[] = [];
  for (const c of session.conversations) {
    log(`\n── ${c.from}`);
    const history: ModelMessage[] = [{ role: 'system', content: deps.systemPrompt }];
    const result: ConversationResult = { from: c.from, calls: [], replies: [] };
    for (const [i, text] of c.messages.entries()) {
      const said = i === 0 ? `[${c.from}]\n${text}` : text;
      log(`customer> ${text}`);
      const { reply, calls } = await chatTurn(history, said, { callModel: deps.callModel, tools: deps.tools, execute: deps.execute });
      result.calls.push(...calls);
      result.replies.push(reply);
      for (const call of calls) log(`  [via] ${call.tool} → ${call.decision === 'deny' ? `DENIED (${call.reason})` : call.error ? 'allowed, tool failed' : 'allowed'}`);
      log(`agent> ${reply}`);
    }
    out.push(result);
  }
  return out;
}

/** The tools a session needs that the surface does not declare. */
export function missingTools(session: Session, declared: string[]): string[] {
  const have = new Set(declared);
  return (session.needs ?? []).filter((t) => !have.has(t));
}

export interface RunLogEntry {
  agent: string;
  did: string;
  kind: 'run' | 'session';
  name: string;
  startedAt: string;
  endedAt: string;
  allowed: number;
  denied: number;
  failed: number;
  /** Why the batch stopped part-way, when it did. */
  error?: string;
}

export function tally(calls: StepResult[]): Pick<RunLogEntry, 'allowed' | 'denied' | 'failed'> {
  return {
    allowed: calls.filter((c) => c.decision === 'allow' && !c.error).length,
    denied: calls.filter((c) => c.decision === 'deny').length,
    failed: calls.filter((c) => c.decision === 'allow' && c.error).length,
  };
}

/** One JSON line per batch, appended. */
export function appendRunLog(file: string, entry: RunLogEntry): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(entry)}\n`);
}
