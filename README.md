# Humanos agent kit

Fill a Humanos organization with test data: agents that register their tools and make real calls, each one verified on
the organization's policy before it runs. Every decision and outcome is written to a signed, hash-chained record, and
that record is what the dashboard, the audit trail and the risk scores read.

Built on [`@humanos/agent-sdk`](https://github.com/Humanos-App/agent-sdk) and the VIA protocol SDK
`@humanos/via-sdk-v03`. `npm install` fetches both from the SDK's repository, pinned to a release tag, and builds the
SDK. There is nothing else to set up.

## The verticals

A vertical is a fictional organization of one kind and the agents it runs, each working against an in-memory back
office. Nothing real is touched.

| Vertical                             | Agents                                                     | Tools             |
| ------------------------------------ | ---------------------------------------------------------- | ----------------- |
| [banking](verticals/banking/agents.ts)     | Northwind Bank UK's App Assistant and Email Assistant | the same 7 on both |
| [insurance](verticals/insurance/agents.ts) | Northwind Mutual's Claims Operations and Policy Administration | 10 each, 3 shared |

Each one has three batches of conversations, two policy versions to publish between them, and a scripted incident.
How to fill an organization, step by step, and how to add a vertical: [verticals/README.md](verticals/README.md).

## How an agent lives on Humanos

1. **Register.** The agent creates its own P-256 key and registers it with its tools. The organization vouches for it,
   and Humanos grades how the key is held.
2. **Policy.** The organization sets each tool's access in the dashboard (Allow, a Limit on its inputs, or Deny) and
   publishes the version.
3. **Act.** Every tool call is proved with the agent's key and verified on the policy: allowed, or denied and the tool
   never runs. The outcome of every allowed call is reported back.

| Access  | A call                                                                     |
| ------- | -------------------------------------------------------------------------- |
| Allow   | allowed                                                                    |
| Limit   | allowed within the limits; otherwise denied `policy_denied`, naming the rule |
| Deny    | denied, `policy_denied`                                                    |
| Not set | the policy's default: allowed, or denied `policy_denied`                   |

## Commands

Requires Node.js 20 or later, and `git` (npm uses it to fetch the SDK). Configuration goes in `.env` (see
`.env.example`).

```
npm install
npm run <vertical> -- <agent> <command>
```

| Command          | Does                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------- |
| `register`       | create the agent's key (`.agent-key-<vertical>-<agent>.json`) and register it with its tools |
| `declare`        | declare its tools again, after changing them                                          |
| `status`         | the organization, the agent's record, each tool's access on the policy               |
| `scenarios`      | list the scripted runs and the batches (offline)                                      |
| `run <scenario>` | a scripted run: `smoke` or `incident`                                                 |
| `session <n>`    | batch `n` through the model, no one at the keyboard (`OPENROUTER_API_KEY`, `VIA_AGENT_MODEL`) |
| `chat`           | you type, the model picks the tools                                                   |

## The library

| File                                 | Does                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| [`lib/agent.ts`](lib/agent.ts)       | what an agent and a vertical are                                             |
| [`lib/surface.ts`](lib/surface.ts)   | one tool definition → the registration and the model's function list         |
| [`lib/stored-key.ts`](lib/stored-key.ts) | the agent's key, kept across runs                                        |
| [`lib/connector.ts`](lib/connector.ts) | registration and declared tools, over the connector                        |
| [`lib/guard.ts`](lib/guard.ts)       | the guard every call goes through                                            |
| [`lib/runner.ts`](lib/runner.ts)     | a guarded call as a result: allowed, denied, or failed                       |
| [`lib/llm.ts`](lib/llm.ts)           | the model loop; a deny goes back to the model as "do not retry"              |
| [`lib/session.ts`](lib/session.ts)   | a batch of conversations through the model, unattended; the run log          |
| [`lib/batches.ts`](lib/batches.ts)   | a vertical's batch files                                                     |
| [`lib/cli.ts`](lib/cli.ts)           | the commands above                                                           |

Each tool is declared as an MCP server describes one: a title, the service it comes from, the JSON Schema of its input
(formats, patterns, allowed values, ranges) and hints on how it behaves (read-only, destructive, idempotent, reaching
outside the organization). The organization sees them beside the tool, and Humanos assesses its risk from them.

## Tests

```
npm test
```

Offline, against `@humanos/agent-sdk/testing`: an in-process verifier that checks each call's proof and evaluates the
policy as Humanos does. They cover each vertical's tools, its incident on version 0 and under v2, its books and its
batch files, and the guard, connector and model loop against doubles.
