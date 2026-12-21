/**
 * What an agent IS, independent of how it is driven: its surface, its world (a back office, in memory), its scripted
 * scenarios and its batches of conversations. A vertical groups the agents one kind of organization runs.
 */
import type { AgentSurface } from './surface.js';

export type ToolImpl = (args: Record<string, unknown>) => unknown | Promise<unknown>;

export interface World {
  impls: Record<string, ToolImpl>;
}

export interface Step {
  tool: string;
  args: Record<string, unknown>;
  /** What the step is for, printed as it runs. */
  note: string;
}

export interface Scenario {
  summary: string;
  steps: Step[];
}

/** One customer's conversation: what they write, turn by turn; the model picks the tools. */
export interface Conversation {
  /** Who is writing, put before their first message, e.g. `Customer CUS-1001 (Emma Clarke), identity verified`. */
  from: string;
  messages: string[];
}

/** A batch of conversations played through the model with no one at the keyboard (`session <name>`). */
export interface Session {
  summary: string;
  /** The tools the session's customers lead to: it refuses to start while the agent's surface lacks one. */
  needs?: string[];
  conversations: Conversation[];
}

export interface AgentDef {
  /** Short id: names the key file and the CLI. */
  id: string;
  label: string;
  surface: AgentSurface;
  systemPrompt: string;
  makeWorld(): World;
  scenarios: Record<string, Scenario>;
  /** Unattended runs through the model (`session <name>`). */
  sessions?: Record<string, Session>;
}

/** The agents one kind of organization runs, e.g. an insurer's claims and policy administration agents. */
export interface Vertical {
  id: string;
  label: string;
  /** By the short name the command line takes: `npm run insurance -- claims register`. */
  agents: Record<string, AgentDef>;
}
