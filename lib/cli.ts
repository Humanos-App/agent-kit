/**
 * The command line every agent shares. The agent supplies its definition; this does the
 * platform lifecycle, over the connector, with the organization's API key:
 *
 *   status            who we are on the platform, the agent's record, each tool's access on the policy
 *   register          mint (or load) the agent's key and register it (v0.3 §16.5), with its tools
 *   declare           declare a registered agent's tools again, as they are now
 *   scenarios         list the scripted scenarios and the batches (offline)
 *   run <scenario>    a scripted, reproducible run: the organization's policy decides each call
 *   chat              a real LLM drives the tools; every call is verified
 *   session <name>    a real LLM answers a batch of conversations with no one at the keyboard
 *
 * `run` and `session` each append a line to `runs/run-log.jsonl`: the agent, the batch, when it started and ended.
 */
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { getPolicy, type AgentPolicy, type ToolAccess } from '@humanos/agent-sdk';
import { ROOT, loadEnv, must } from './env.js';
import { storedSoftwareKey } from './stored-key.js';
import { call, connect, declareTools, getActor, registerAgent, serves, type ServerInfo } from './connector.js';
import { guardFor } from './guard.js';
import { toLlmTools } from './surface.js';
import { describe as describeResult, guardedCall, runSteps, type StepResult } from './runner.js';
import { chatTurn, openRouter, type ModelMessage } from './llm.js';
import { appendRunLog, missingTools, playSession, tally, type RunLogEntry } from './session.js';
import type { AgentDef } from './agent.js';

const log = (line = ''): void => console.log(line);

/** Where `run` and `session` record each batch. */
export const RUN_LOG = join(ROOT, 'runs', 'run-log.jsonl');

/**
 * Run a batch and log it, also when it fails part-way: the calls made before the failure are on the agent's chain all
 * the same. `sofar` is what was made, when the batch collects it as it goes.
 */
async function logged(
  def: AgentDef,
  did: string,
  kind: RunLogEntry['kind'],
  name: string,
  batch: () => Promise<StepResult[]>,
  sofar: StepResult[] = [],
): Promise<StepResult[]> {
  const startedAt = new Date().toISOString();
  let results = sofar;
  let error: string | undefined;
  try {
    results = await batch();
    return results;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    throw e;
  } finally {
    appendRunLog(RUN_LOG, { agent: def.id, did, kind, name, startedAt, endedAt: new Date().toISOString(), ...tally(results), ...(error ? { error } : {}) });
  }
}

const ACTING = "the organization's policy decides each call";

/** The dashboard's names for a tool's access; a tool not set reads by the policy's default. */
const ACCESS: Record<Exclude<ToolAccess, 'not_set'>, string> = { allow: 'Allow', rules: 'Limit', mandate: 'Delegate', deny: 'Deny' };
const BY_DEFAULT = { allow: 'Allowed by default', deny: 'Blocked by default' } as const;

/** The policy in force and its default, and each declared tool's access by its dashboard name, with the controls behind it. */
function logPolicy(view: AgentPolicy): void {
  const byDefault = view.policy?.default ?? 'allow';
  log(
    view.policy
      ? `policy v${view.policy.version} (${view.policy.id}), a tool not set: ${BY_DEFAULT[byDefault].toLowerCase()}`
      : 'no policy decides these calls: every call is refused',
  );
  if (view.standing) log(`  every call is refused: ${view.standing}`);
  const width = Math.max(0, ...view.tools.map((t) => t.tool.length));
  for (const t of view.tools) {
    const names = (t.access === 'rules' ? t.controls : t.mandateControls)?.map((c) => c.name) ?? [];
    const access = t.access === 'not_set' ? BY_DEFAULT[byDefault] : ACCESS[t.access];
    log(`  ${t.tool.padEnd(width)}  ${access}${names.length ? ` · ${names.join(', ')}` : ''}`);
  }
}

/** The commands that reach the connector (`scenarios` does not); anything else is refused before connecting. */
const COMMANDS = ['status', 'register', 'declare', 'run', 'chat', 'session'];

export async function runCli(def: AgentDef, argv: string[] = process.argv.slice(2)): Promise<void> {
  loadEnv();
  const [cmd = 'status', ...rest] = argv;

  if (cmd === 'scenarios') {
    for (const [name, s] of Object.entries(def.scenarios)) log(`${name.padEnd(14)} ${s.summary}`);
    const sessions = Object.entries(def.sessions ?? {}).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
    for (const [name, s] of sessions) log(`session ${name.padEnd(6)} ${s.summary}`);
    return;
  }

  if (!COMMANDS.includes(cmd)) throw new Error(`unknown command "${cmd}" — ${['scenarios', ...COMMANDS].join(' | ')}`);
  const client = connect();
  await client.initialize();
  const key = await storedSoftwareKey(join(ROOT, `.agent-key-${def.id}.json`));
  if (key.minted) log(`minted a new P-256 key for ${def.label}`);

  switch (cmd) {
    case 'status': {
      const info = await call<ServerInfo>(client, 'server_info');
      log(`connected as ${info.subject} (org ${info.credential.organization}, signs decisions: ${info.credential.canSignDecisions})`);
      if (!key.did) {
        log(`${def.label}: not registered — run \`register\``);
      } else {
        const actor = await getActor(client, key.did);
        const a = actor?.record;
        if (!actor) {
          log(`${def.label} ${key.did}: registered (this connector does not read an agent's record)`);
        } else if (!a) {
          log(`${def.label} ${key.did}: registered, its chain not written yet`);
        } else {
          const op = a.operator ? `operated by ${a.operator.org}${a.operator.relation ? ` (${a.operator.relation})` : ''}` : 'no AFFILIATION yet';
          log(`${def.label} ${key.did}: ${a.actorType}, ${a.status}, ${a.assurance ?? '?'}/${a.binding ?? '?'}, ${op}`);
        }
      }
      if (key.did && (await serves(client, 'get_policy'))) logPolicy(await getPolicy(client, key.did));
      return;
    }

    case 'register': {
      if (key.did) return log(`already registered as ${key.did}`);
      const reg = await registerAgent(client, key, def.surface);
      key.save(reg.did);
      log(`registered ${reg.did} — ${reg.granted.assurance}/${reg.granted.binding}${reg.degradedFrom ? ` (degraded from ${reg.degradedFrom})` : ''}`);
      return;
    }

    case 'declare': {
      if (!key.did) throw new Error('register first');
      const r = await declareTools(client, key.did, def.surface);
      log(`declared ${r.recorded} tools under "${def.surface.service}"${r.absent ? ` · ${r.absent} no longer declared` : ''}`);
      for (const s of r.skipped) log(`  skipped ${s.name ?? `#${s.index}`}: ${s.reason}`);
      log(`  next: ${r.next}`);
      return;
    }

    case 'run': {
      const name = rest.find((a) => !a.startsWith('--')) ?? 'smoke';
      const scenario = def.scenarios[name];
      if (!scenario) throw new Error(`no scenario "${name}" — try \`scenarios\``);
      const declared = new Set(def.surface.tools.map((t) => t.name));
      const undeclared = [...new Set(scenario.steps.map((s) => s.tool))].filter((t) => !declared.has(t));
      if (undeclared.length) throw new Error(`scenario "${name}" calls ${undeclared.join(', ')}, which this agent does not declare yet`);
      const { guard } = await guardFor(client, key);
      log(`${def.label} · scenario "${name}": ${scenario.summary}`);
      log(ACTING);
      const results = await logged(def, key.did!, 'run', name, () => runSteps(guard, def.makeWorld(), scenario.steps, log));
      const denied = results.filter((r) => r.decision === 'deny').length;
      log(`done: ${results.length - denied} allowed, ${denied} denied — every decision and outcome is on the agent's chain under the policy`);
      return;
    }

    case 'chat': {
      const { guard } = await guardFor(client, key);
      const callModel = openRouter({ apiKey: must('OPENROUTER_API_KEY'), model: process.env.VIA_AGENT_MODEL, title: def.label });
      const world = def.makeWorld();
      const tools = toLlmTools(def.surface);
      const history: ModelMessage[] = [{ role: 'system', content: def.systemPrompt }];
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      log(`${def.label} — ${ACTING}. Empty line to quit.`);
      try {
        for (;;) {
          const text = (await rl.question('\nyou> ')).trim();
          if (!text) break;
          const { reply, calls } = await chatTurn(history, text, { callModel, tools, execute: (t, a) => guardedCall(guard, world, t, a) });
          for (const c of calls) log(`  [via] ${describeResult(c)}`);
          log(`\n${def.id}> ${reply}`);
        }
      } finally {
        rl.close();
      }
      return;
    }

    case 'session': {
      const name = rest.find((a) => !a.startsWith('--'));
      const session = name ? def.sessions?.[name] : undefined;
      if (!name || !session) throw new Error(`no session "${name ?? ''}" — try \`scenarios\``);
      const missing = missingTools(session, def.surface.tools.map((t) => t.name));
      if (missing.length) throw new Error(`session "${name}" needs ${missing.join(', ')}, which this agent does not have`);
      const { guard } = await guardFor(client, key);
      // The platform must know the tools before the model calls them: declared now if it lists one as missing.
      const listed = new Set((await getPolicy(client, key.did!)).tools.map((t) => t.tool));
      const undeclared = missingTools(session, [...listed]);
      if (undeclared.length) {
        const r = await declareTools(client, key.did!, def.surface);
        log(`declared ${r.recorded} tools first: ${undeclared.join(', ')} were not declared yet`);
      }
      const callModel = openRouter({ apiKey: must('OPENROUTER_API_KEY'), model: process.env.VIA_AGENT_MODEL, title: def.label });
      const world = def.makeWorld();
      log(`${def.label} · session "${name}": ${session.summary}`);
      log(`${ACTING}; model ${process.env.VIA_AGENT_MODEL || 'openai/gpt-4o-mini'}`);
      const calls: StepResult[] = [];
      await logged(def, key.did!, 'session', name, async () => {
        await playSession(session, {
          systemPrompt: def.systemPrompt,
          callModel,
          tools: toLlmTools(def.surface),
          execute: async (t, a) => {
            const r = await guardedCall(guard, world, t, a);
            calls.push(r);
            return r;
          },
          log,
        });
        return calls;
      }, calls);
      const counts = tally(calls);
      log(`\ndone: ${session.conversations.length} conversations · ${counts.allowed} allowed, ${counts.denied} denied, ${counts.failed} failed in the tool`);
      return;
    }

    default:
      throw new Error(`unknown command "${cmd}"`);
  }
}

/**
 * What went wrong, in one line. A request that never reached the connector says only `fetch failed`, and its reason
 * (refused, unknown host, TLS) is in `cause`, so it is named with the URL it was for.
 */
export function errorLine(e: unknown, url = process.env.HUMANOS_MCP_URL): string {
  if (!(e instanceof Error)) return String(e);
  if (e.message !== 'fetch failed') return e.message;
  const why = e.cause instanceof Error ? e.cause.message : 'no reason given';
  const hint = url && /^https:\/\/(localhost|127\.0\.0\.1)\b/.test(url) ? ' — a local connector serves http, not https' : '';
  return `could not reach the connector at ${url ?? '(HUMANOS_MCP_URL unset)'}: ${why}${hint}`;
}

export function main(def: AgentDef, argv: string[] = process.argv.slice(2)): void {
  runCli(def, argv).catch((e) => {
    console.error(errorLine(e));
    process.exit(1);
  });
}
