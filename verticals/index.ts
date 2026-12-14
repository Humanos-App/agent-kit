/** Every vertical, by the name `npm run <vertical>` takes. */
import type { Vertical } from '../lib/agent.js';
import { banking } from './banking/agents.js';
import { insurance } from './insurance/agents.js';

export const VERTICALS: Record<string, Vertical> = { banking, insurance };
