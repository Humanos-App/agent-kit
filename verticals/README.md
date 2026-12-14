# Verticals: test data for an organization

Each vertical is a fictional organization of one kind and the agents it runs. To fill a Humanos organization with test
data, you run that vertical's agents against it. They register their tools, then play three short batches of
conversations through a model, and you publish two policy versions between the batches. Every call is verified on the
organization's policy, so the organization ends up with agents, tools, controls (one for each Limit), two policy
versions, and a record of calls that were allowed, refused and failed.

| Vertical    | Plays                            | Agents (`npm run <vertical> -- <agent>`)                  | Tools                               |
| ----------- | -------------------------------- | --------------------------------------------------------- | ----------------------------------- |
| `banking`   | Northwind Bank UK, a retail bank | `app`: Northwind App Assistant, `email`: Northwind Email Assistant | the same 7 on both                  |
| `insurance` | Northwind Mutual, an insurer     | `claims`: Northwind Claims Operations, `policy`: Northwind Policy Administration | 10 each, 3 shared                   |

## Filling an organization

Commands run from the agent-kit folder. The steps for insurance are below; for banking, use `banking`, `app` and
`email` instead.

**Before you start**

1. In the organization's dashboard, create an API key. Its signing secret is shown once.
2. Copy `.env.example` to `.env` and put them in as `HUMANOS_API_KEY` and `HUMANOS_SIGNATURE_SECRET`. Set
   `HUMANOS_MCP_URL` to the connector of your organization's environment (`.env.example` lists them), and
   `OPENROUTER_API_KEY` to an [OpenRouter](https://openrouter.ai) key for the model.
3. To fill a second organization with a vertical you already ran, move its key files (`.agent-key-insurance-*.json`)
   and `runs/` out of the way first. A key file keeps the DID it registered, so `register` would answer "already
   registered", and the books in `runs/` would carry over the first organization's changes.

**The run**

| Step | Do                                                                                          | Leaves                                     |
| ---- | ------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 1    | `npm run insurance -- claims register`, then `npm run insurance -- policy register`         | two agents, their tools declared           |
| 2    | `npm run insurance -- claims run smoke`, then `policy run smoke`                            | two reads each: the connection works       |
| 3    | In the dashboard, name the agents as in the table above                                     |                                            |
| 4    | `npm run insurance -- claims session 1`, then `policy session 1`                            | calls on version 0: every one allowed      |
| 5    | Publish **v1** from [insurance/policy.md](insurance/policy.md); check it with `status` on both | the first policy version and its controls |
| 6    | `session 2` on claims, then on policy                                                       | the first refusals                         |
| 7    | Publish **v2**; `status` on both                                                            | the second version                         |
| 8    | `session 3` on claims, then on policy                                                       | refusals under v2, one change now allowed  |
| 9    | `run incident` on claims, then on policy                                                    | the scripted fraud, refused where v2 says  |

Run the agents in the order shown in each step: the two insurance agents share one back office, and a later batch
reads what an earlier one changed. The whole run takes about ten minutes. Each `run` and `session` appends when it
started and ended to `runs/run-log.jsonl`.

**Publishing a version**

- Saving limits does not publish them. Use the publish bar at the foot of the Policy page, and confirm with your passkey
  or the emailed code.
- v1 is for every agent. v2 changes a few entries for every agent and adds one per-agent entry: pick that agent by the
  name you gave it, and leave Other agents as in v1.
- Before you publish, open each Limit and read its operator: "is one of" and "is not one of" sit side by side, and an
  amount's limit is "at most", not "less than".
- `status` lists each tool's access as the agent gets it. Compare it with the version's table before you run the
  next batch.

## Adding a vertical

A vertical is a folder here, registered in [index.ts](index.ts) with an npm script in `package.json`:

| File                 | Holds                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `agents.ts`          | the tools (an MCP-style declaration each), the prompts, each agent's definition, the `Vertical` |
| `world.ts`           | the back office in memory, with its opening data; the books are saved in `runs/` between runs   |
| `scenarios.ts`       | `smoke` (two reads) and `incident` (a scripted run that v2 refuses in part) for each agent      |
| `batches/1..3.json`  | the conversations: version 0, after v1, after v2; one folder for each agent when they differ    |
| `policy.md`          | v1 and v2, tool by tool, and what each agent should be refused in each batch                    |

Write the policy as the two verticals here do: every entry of v1 for every agent, so both agents are refused alike; v2
changes a few of them and adds one per-agent entry, so the agents differ on one tool. Write the batches so that batch 1
has every kind of call, batch 2 hits v1's limits, and batch 3 hits v2's, makes one call v2 opened, and one call the
per-agent entry allows only one agent. A tool a Limit reads from must make that input required. Add a test like
[insurance.spec.ts](../test/insurance.spec.ts): it checks the tools, the incident under version 0 and v2, and the
batch files.
