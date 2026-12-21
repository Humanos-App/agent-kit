/**
 * A vertical's batches of conversations, one file each: `1.json` is session `1`. They are played in order, with a
 * policy version published between them, so what changes from one batch to the next is the policy's doing.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Session } from './agent.js';

/** `2.json` → `2`. */
export function batchName(file: string): string {
  const m = file.match(/^(\d+)\.json$/);
  if (!m) throw new Error(`${file}: a batch file is named <n>.json`);
  return m[1]!;
}

export function loadBatches(dir: string): Record<string, Session> {
  const out: Record<string, Session> = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    out[batchName(file)] = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Session;
  }
  return out;
}
