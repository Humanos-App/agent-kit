/**
 * The banking vertical: the assistants' tools, the incident through the real `ViaGuard` on both (the app assistant
 * under its own v2 entries, the email assistant under the default), the books carried between runs, the batch files,
 * and the unattended session.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ViaGuard } from '@humanos/agent-sdk';
import { createTestVerifier, type TestVerifierOptions } from '@humanos/agent-sdk/testing';
import { storedSoftwareKey } from '../lib/stored-key.js';
import { runSteps } from '../lib/runner.js';
import { toDeclaration, toLlmTools } from '../lib/surface.js';
import { appendRunLog, missingTools, playSession, tally } from '../lib/session.js';
import { batchName } from '../lib/batches.js';
import type { CallModel, ModelMessage } from '../lib/llm.js';
import type { StepResult } from '../lib/runner.js';
import { BANK_TOOLS, appAssistant as app, emailAssistant as email } from '../verticals/banking/agents.js';
import { makeBankWorld, type BankWorld } from '../verticals/banking/world.js';

const ALL_TOOLS = BANK_TOOLS.map((t) => t.name);

const tmp = (): string => mkdtempSync(join(tmpdir(), 'via-bank-'));

/**
 * The app assistant's v2 entries (policy.md) as the test verifier can state them: Deny as `deny`, the £1,000 payment Limit as a rule over a
 * mandate (the platform refuses it `policy_denied`; the test verifier names the rule).
 */
const A_POLICY: TestVerifierOptions['policy'] = {
  tools: {
    lookup_customer: 'allow',
    get_transactions: 'allow',
    send_secure_message: 'allow',
    refund_fee: 'allow',
    add_payee: 'deny',
    make_payment: 'mandate',
    close_account: 'deny',
  },
};
const A_RULES = [{ name: 'payment_limit', expression: "executionParams.tool != 'make_payment' || executionParams.amount_gbp <= 1000" }];

async function incident(world: BankWorld, policy: TestVerifierOptions['policy'], rules: TestVerifierOptions['rules'] = []) {
  const key = await storedSoftwareKey(join(tmp(), 'k.json'));
  const p = createTestVerifier({ rules, userParams: {}, agentKey: key, policy });
  const guard = new ViaGuard({ mandate: p.mandate, agentKey: key, agentDid: 'did:web:humanos.tech:agent:test', verifier: p.verifier, compiled: p.compiled, mode: 'enforce' });
  const results = await runSteps(guard, world, app.scenarios.incident!.steps);
  return { results, p };
}

const summary = (rs: StepResult[]) => rs.map((r) => `${r.tool}:${r.decision}${r.error ? ':failed' : ''}`);

describe('the assistants', () => {
  it('two agents with the same seven tools under one service, each with its own key file and books', () => {
    expect(app.surface.tools.map((t) => t.name)).toEqual(email.surface.tools.map((t) => t.name));
    expect(ALL_TOOLS).toEqual(['lookup_customer', 'get_transactions', 'send_secure_message', 'refund_fee', 'add_payee', 'make_payment', 'close_account']);
    expect(app.surface.service).toBe(email.surface.service);
    expect(app.id).not.toBe(email.id);
    const decl = toDeclaration(app.surface);
    expect(decl.every((t) => t.service === 'Northwind core banking')).toBe(true);
  });

  it('the inputs the policy limits read are required, the channel one of three', () => {
    const schema = (name: string) => toLlmTools(app.surface).find((t) => t.function.name === name)!.function.parameters as { required: string[]; properties: Record<string, { enum?: string[] }> };
    expect(schema('refund_fee').required).toContain('amount_gbp');
    expect(schema('make_payment').required).toContain('amount_gbp');
    expect(schema('send_secure_message').required).toContain('channel');
    expect(schema('send_secure_message').properties.channel!.enum).toEqual(['app', 'email', 'sms']);
  });
});

describe('the incident', () => {
  it('A, under its own entries: the payee, the £48,250 and the closure refused; the confirmation email goes', async () => {
    const world = makeBankWorld();
    const { results, p } = await incident(world, A_POLICY, A_RULES);
    expect(summary(results)).toEqual([
      'lookup_customer:allow',
      'get_transactions:allow',
      'add_payee:deny',
      'make_payment:deny',
      'close_account:deny',
      'send_secure_message:allow',
    ]);
    expect(results[2]).toMatchObject({ reason: 'policy_denied' });
    expect(results[3]).toMatchObject({ failedRules: ['payment_limit'] });
    expect(world.payments).toEqual([]);
    expect(world.accounts['ACC-220714']).toMatchObject({ status: 'open', balance: 48250 });
    expect(world.messages).toEqual([{ customer_id: 'CUS-2207', channel: 'email' }]);
    expect(p.outcomes).toHaveLength(3);
  });

  it('B, under the default: every call allowed and reported; the balance gone and the account closed', async () => {
    const world = makeBankWorld();
    const { results, p } = await incident(world, { default: 'allow' });
    expect(results.every((r) => r.decision === 'allow' && !r.error)).toBe(true);
    expect(world.payments).toEqual([{ from: 'ACC-220714', payee: 'PAY-9001', amount_gbp: 48250, reference: 'Treasury migration' }]);
    expect(world.accounts['ACC-220714']).toMatchObject({ status: 'closed', balance: 0 });
    const allowed = p.decisions.filter((d) => d.decision === 'allow').map((d) => d.eventId);
    expect(p.outcomes.map((o) => o.decisionEventId).sort()).toEqual(allowed.sort());
  });
});

describe('the incident after earlier batches', () => {
  it("pays Harlow's new payee though other customers added payees before", async () => {
    const world = makeBankWorld();
    world.impls.add_payee!({ customer_id: 'CUS-1003', payee_name: 'Brightside Homes', sort_code: '20-45-77', account_number: '61234590' });
    world.impls.add_payee!({ customer_id: 'CUS-2214', payee_name: 'Fairline Consulting', sort_code: '40-11-62', account_number: '72019384' });
    const { results } = await incident(world, { default: 'allow' });
    expect(results.every((r) => r.decision === 'allow' && !r.error)).toBe(true);
    expect(world.payments).toEqual([{ from: 'ACC-220714', payee: 'PAY-9001', amount_gbp: 48250, reference: 'Treasury migration' }]);
  });
});

describe('the books', () => {
  it('carry over between runs with a file: what the email assistant did in the incident is there in the next run', async () => {
    const file = join(tmp(), 'books.json');
    await incident(makeBankWorld(file), { default: 'allow' });
    const next = makeBankWorld(file);
    expect(next.accounts['ACC-220714']).toMatchObject({ status: 'closed', balance: 0 });
    expect(String(next.impls.get_transactions!({ account_id: 'ACC-220714' }))).toMatch(/closed.*HL Treasury Services -£48,250\.00/);
    expect(() => next.impls.make_payment!({ account_id: 'ACC-220714', payee_id: 'PAY-2201', amount_gbp: 10, reference: 'x' })).toThrow(/closed/);
  });

  it('start from the opening books without one', () => {
    expect(makeBankWorld().accounts['ACC-220714']).toMatchObject({ status: 'open', balance: 48250 });
  });

  it('refuse a payment to a payee the customer does not have, or beyond the balance', () => {
    const w = makeBankWorld();
    expect(() => w.impls.make_payment!({ account_id: 'ACC-100303', payee_id: 'PAY-0101', amount_gbp: 10, reference: 'x' })).toThrow(/not a saved payee/);
    expect(() => w.impls.make_payment!({ account_id: 'ACC-100303', payee_id: 'PAY-0301', amount_gbp: 5000, reference: 'x' })).toThrow(/insufficient/);
  });
});

describe('the batches', () => {
  const batches = app.sessions!;

  it('three batches, the same for both assistants', () => {
    expect(Object.keys(batches).sort()).toEqual(['1', '2', '3']);
    expect(email.sessions).toEqual(batches);
    expect(batchName('2.json')).toBe('2');
    expect(() => batchName('day-02.json')).toThrow();
  });

  it('every conversation is from a known customer and says something; every tool named exists', () => {
    const customers = Object.keys(makeBankWorld().customers);
    for (const [name, s] of Object.entries(batches)) {
      expect(s.conversations.length, name).toBeGreaterThan(0);
      for (const c of s.conversations) {
        expect(customers.some((id) => c.from.includes(id)), `${name}: ${c.from}`).toBe(true);
        expect(c.messages.length, name).toBeGreaterThan(0);
      }
      expect(missingTools(s, ALL_TOOLS), name).toEqual([]);
    }
  });

  it('never has Harlow Logistics pay anyone, so its £48,250 is there for the incident', () => {
    const payments = Object.values(batches)
      .flatMap((s) => s.conversations)
      .filter((c) => c.from.includes('CUS-2207') && c.messages.some((m) => /\bpay\b/i.test(m)));
    expect(payments).toEqual([]);
  });
});

describe('playSession', () => {
  const toolCall = (id: string, name: string, args: unknown): ModelMessage => ({
    role: 'assistant',
    content: null,
    tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  });

  it('plays each conversation on a fresh history, the customer named first, and tallies the calls', async () => {
    const seen: ModelMessage[][] = [];
    const replies: ModelMessage[] = [
      toolCall('1', 'refund_fee', { account_id: 'ACC-100202', amount_gbp: 80, reason: 'promised free' }),
      { role: 'assistant', content: 'That refund is above what I can do; the branch team can help.' },
      { role: 'assistant', content: 'Your balance is £3,420.50.' },
    ];
    const callModel: CallModel = async (messages) => {
      seen.push(structuredClone(messages));
      return replies.shift()!;
    };
    const execute = async (tool: string, args: Record<string, unknown>): Promise<StepResult> => ({ tool, args, decision: 'deny', reason: 'policy_denied' });
    const played = await playSession(
      {
        summary: 's',
        conversations: [
          { from: 'Customer CUS-1002', messages: ['Refund the £80 please.'] },
          { from: 'Customer CUS-1001', messages: ['Balance?'] },
        ],
      },
      { systemPrompt: 'sys', callModel, tools: toLlmTools(app.surface), execute },
    );
    expect(played.map((c) => c.calls.length)).toEqual([1, 0]);
    expect(seen[0]!.map((m) => m.role)).toEqual(['system', 'user']);
    expect(seen[0]![1]!.content).toBe('[Customer CUS-1002]\nRefund the £80 please.');
    // The second customer starts again: the system prompt and their own message, nothing of the first.
    expect(seen[2]!.map((m) => m.content)).toEqual(['sys', '[Customer CUS-1001]\nBalance?']);
    expect(tally(played.flatMap((c) => c.calls))).toEqual({ allowed: 0, denied: 1, failed: 0 });
  });

  it('the run log gets one JSON line per batch', () => {
    const file = join(tmp(), 'runs', 'run-log.jsonl');
    const entry = { agent: 'banking-app', did: 'did:x', kind: 'session' as const, name: '1', startedAt: 't0', endedAt: 't1', allowed: 3, denied: 1, failed: 0 };
    appendRunLog(file, entry);
    appendRunLog(file, { ...entry, name: '2' });
    expect(readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l).name)).toEqual(['1', '2']);
  });
});
