/**
 * `npm run <vertical> -- <agent> <command>`, e.g. `npm run insurance -- claims register`: the vertical's agent, driven
 * by the shared command line (lib/cli.ts). How to fill an organization with a vertical's data: verticals/README.md.
 */
import { main } from '../lib/cli.js';
import { VERTICALS } from './index.js';

const [verticalId = '', agentName = '', ...argv] = process.argv.slice(2);
const vertical = VERTICALS[verticalId];
const agent = vertical?.agents[agentName];
if (!vertical) {
  console.error(`no vertical "${verticalId}" — one of ${Object.keys(VERTICALS).join(', ')}`);
  process.exit(1);
} else if (!agent) {
  console.error(`${vertical.label}: name the agent — npm run ${vertical.id} -- <${Object.keys(vertical.agents).join(' | ')}> <command>`);
  process.exit(1);
} else {
  main(agent, argv);
}
