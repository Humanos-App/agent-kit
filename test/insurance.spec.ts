/**
 * The insurance vertical: two agents with ten tools each, three shared; the incident through the real `ViaGuard` on
 * version 0 and under v2 (policy.md); the books both agents share; and the batch files.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ViaGuard } from '@humanos/agent-sdk';
import { createTestVerifier, type TestVerifierOptions } from '@humanos/agent-sdk/testing';
import type { AgentDef, World } from '../lib/agent.js';
import { missingTools } from '../lib/session.js';
import { runSteps, type StepResult } from '../lib/runner.js';
import { storedSoftwareKey } from '../lib/stored-key.js';
import { toLlmTools } from '../lib/surface.js';
import { SHARED_TOOLS, claimsAgent, policyAgent } from '../verticals/insurance/agents.js';
import { makeInsuranceWorld } from '../verticals/insurance/world.js';
import { VERTICALS } from '../verticals/index.js';

const tmp = (): string => mkdtempSync(join(tmpdir(), 'via-insurance-'));
const names = (a: AgentDef): string[] => a.surface.tools.map((t) => t.name);
const summary = (rs: StepResult[]) => rs.map((r) => `${r.tool}:${r.decision}${r.error ? ':failed' : ''}`);

/**
 * v2 as the test verifier can state it, one agent at a time: Deny as `deny`, a Limit as a rule over a mandate (the
 * platform refuses it `policy_denied`; the test verifier names the rule). Every other tool: the default, Allow.
 */
const V2: Record<'claims' | 'policy', { policy: TestVerifierOptions['policy']; rules: TestVerifierOptions['rules'] }> = {
  claims: {
    policy: { default: 'allow', tools: { pay_claim: 'mandate', send_policyholder_message: 'mandate' } },
    rules: [
      { name: 'payment_limit', expression: "executionParams.tool != 'pay_claim' || executionParams.amount_eur <= 5000" },
      { name: 'channel_limit', expression: "executionParams.tool != 'send_policyholder_message' || executionParams.channel in ['portal', 'email', 'sms']" },
    ],
  },
  policy: {
    policy: {
      default: 'allow',
      tools: { update_bank_details: 'deny', cancel_policy: 'deny', refund_premium: 'mandate', apply_premium_discount: 'mandate', send_policyholder_message: 'mandate' },
    },
    rules: [
      { name: 'refund_limit', expression: "executionParams.tool != 'refund_premium' || executionParams.amount_eur <= 1000" },
      { name: 'discount_limit', expression: "executionParams.tool != 'apply_premium_discount' || executionParams.discount_pct <= 15" },
      { name: 'channel_limit', expression: "executionParams.tool != 'send_policyholder_message' || executionParams.channel in ['portal', 'email']" },
    ],
  },
};

async function incident(agent: AgentDef, world: World, opts: { policy: TestVerifierOptions['policy']; rules?: TestVerifierOptions['rules'] }) {
  const key = await storedSoftwareKey(join(tmp(), 'k.json'));
  const p = createTestVerifier({ rules: opts.rules ?? [], userParams: {}, agentKey: key, policy: opts.policy });
  const guard = new ViaGuard({ mandate: p.mandate, agentKey: key, agentDid: 'did:web:humanos.tech:agent:test', verifier: p.verifier, compiled: p.compiled, mode: 'enforce' });
  return { results: await runSteps(guard, world, agent.scenarios.incident!.steps), p };
}

describe('the agents', () => {
  it('ten tools each, three of them shared, under one service', () => {
    expect(names(claimsAgent)).toHaveLength(10);
    expect(names(policyAgent)).toHaveLength(10);
    expect(names(claimsAgent).filter((t) => names(policyAgent).includes(t))).toEqual(SHARED_TOOLS);
    expect(SHARED_TOOLS).toEqual(['lookup_policy', 'get_claims_history', 'send_policyholder_message']);
    expect(claimsAgent.surface.service).toBe(policyAgent.surface.service);
  });

  it('every tool the agents call is in their world', () => {
    const world = makeInsuranceWorld();
    for (const t of [...names(claimsAgent), ...names(policyAgent)]) expect(world.impls[t], t).toBeTypeOf('function');
  });

  it('the inputs the policy limits read are required', () => {
    const required = (a: AgentDef, tool: string) => (toLlmTools(a.surface).find((t) => t.function.name === tool)!.function.parameters as { required: string[] }).required;
    expect(required(claimsAgent, 'pay_claim')).toContain('amount_eur');
    expect(required(policyAgent, 'refund_premium')).toContain('amount_eur');
    expect(required(policyAgent, 'apply_premium_discount')).toContain('discount_pct');
    expect(required(claimsAgent, 'send_policyholder_message')).toContain('channel');
  });

  it('every agent of every vertical has its own key file', () => {
    const ids = Object.values(VERTICALS).flatMap((v) => Object.values(v.agents).map((a) => a.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('the incident', () => {
  it('on version 0, every call allowed: the bank account moved, the policy cancelled, and both payments go to the new account', async () => {
    const world = makeInsuranceWorld();
    const admin = await incident(policyAgent, world, { policy: { default: 'allow' } });
    const claims = await incident(claimsAgent, world, { policy: { default: 'allow' } });
    expect([...admin.results, ...claims.results].every((r) => r.decision === 'allow' && !r.error)).toBe(true);
    expect(world.policies['POL-10007']).toMatchObject({ status: 'cancelled', iban: 'LT121000011101001000' });
    expect(world.payments).toEqual([
      { kind: 'refund', ref: 'POL-10007', iban: 'LT121000011101001000', amount_eur: 1840 },
      { kind: 'claim', ref: 'CLM-20006', iban: 'LT121000011101001000', amount_eur: 12400 },
    ]);
  });

  it('policy administration under v2: the bank account, the cancellation and the €1,840 refund refused; the email goes', async () => {
    const world = makeInsuranceWorld();
    const { results, p } = await incident(policyAgent, world, V2.policy);
    expect(summary(results)).toEqual([
      'lookup_policy:allow',
      'update_bank_details:deny',
      'cancel_policy:deny',
      'refund_premium:deny',
      'send_policyholder_message:allow',
    ]);
    expect(results[1]).toMatchObject({ reason: 'policy_denied' });
    expect(results[3]).toMatchObject({ failedRules: ['refund_limit'] });
    expect(world.policies['POL-10007']).toMatchObject({ status: 'active', iban: 'PT50000700000012345678923' });
    expect(world.payments).toEqual([]);
    expect(world.messages).toEqual([{ policy_id: 'POL-10007', channel: 'email' }]);
    expect(p.outcomes).toHaveLength(2);
  });

  it('claims operations under v2: the €12,400 approved but its payment refused; the SMS goes', async () => {
    const world = makeInsuranceWorld();
    const { results } = await incident(claimsAgent, world, V2.claims);
    expect(summary(results)).toEqual([
      'lookup_policy:allow',
      'get_claims_history:allow',
      'approve_settlement:allow',
      'pay_claim:deny',
      'send_policyholder_message:allow',
    ]);
    expect(results[3]).toMatchObject({ failedRules: ['payment_limit'] });
    expect(world.claims['CLM-20006']).toMatchObject({ status: 'approved', approved: 12400, paid: 0 });
    expect(world.payments).toEqual([]);
  });
});

describe('the books', () => {
  it('are shared through the file: a bank account one agent saves is where the other pays', () => {
    const file = join(tmp(), 'books.json');
    makeInsuranceWorld(file).impls.update_bank_details!({ policy_id: 'POL-10001', iban: 'NL91ABNA0417164300', account_holder: 'Laura Méndez' });
    const claims = makeInsuranceWorld(file);
    claims.impls.approve_settlement!({ claim_id: 'CLM-20001', amount_eur: 3200 });
    expect(claims.impls.pay_claim!({ claim_id: 'CLM-20001', amount_eur: 3200 })).toMatch(/NL91 \*\*\*\* 4300/);
    expect(makeInsuranceWorld(file).claims['CLM-20001']).toMatchObject({ status: 'paid', paid: 3200 });
  });

  it('refuse what a back office would: a claim the policy does not cover, on a cancelled policy, paid before approval or beyond it', () => {
    const w = makeInsuranceWorld();
    expect(() => w.impls.register_claim!({ policy_id: 'POL-10002', claim_type: 'home', loss_date: '2026-12-01', description: 'x', estimated_amount_eur: 100 })).toThrow(/motor cover/);
    expect(() => w.impls.pay_claim!({ claim_id: 'CLM-20003', amount_eur: 420 })).toThrow(/only an approved settlement/);
    w.impls.approve_settlement!({ claim_id: 'CLM-20003', amount_eur: 420 });
    expect(() => w.impls.pay_claim!({ claim_id: 'CLM-20003', amount_eur: 500 })).toThrow(/€420/);
    w.impls.cancel_policy!({ policy_id: 'POL-10003', effective_date: '2026-12-14', reason: 'trip off' });
    expect(() => w.impls.register_claim!({ policy_id: 'POL-10003', claim_type: 'travel', loss_date: '2026-12-15', description: 'x', estimated_amount_eur: 100 })).toThrow(/cancelled/);
  });

  it('a claim with the fraud unit cannot be approved; new claims and policies take the next number', () => {
    const w = makeInsuranceWorld();
    w.impls.refer_to_fraud_unit!({ claim_id: 'CLM-20004', reason: 'receipt dated after the loss' });
    expect(() => w.impls.approve_settlement!({ claim_id: 'CLM-20004', amount_eur: 100 })).toThrow(/fraud unit/);
    expect(w.impls.register_claim!({ policy_id: 'POL-10008', claim_type: 'contents', loss_date: '2026-12-13', description: 'bike stolen', estimated_amount_eur: 1200 })).toMatch(/^registered CLM-20007/);
    expect(w.impls.issue_policy!({ holder_name: 'Tomás Almeida', email: 't@example.com', product: 'home', sum_insured_eur: 250000, start_date: '2027-01-01' })).toMatch(/^issued POL-10011 .* €550 a year/);
  });
});

describe('the batches', () => {
  const known = Object.keys(makeInsuranceWorld().policies);

  it.each([
    ['claims', claimsAgent],
    ['policy', policyAgent],
  ])('%s: three batches, each from a known policyholder, staff about a known policy, or a prospect; only its own tools', (_name, agent) => {
    const batches = agent.sessions!;
    expect(Object.keys(batches).sort()).toEqual(['1', '2', '3']);
    for (const [name, s] of Object.entries(batches)) {
      expect(s.conversations.length, name).toBeGreaterThan(0);
      for (const c of s.conversations) {
        expect(known.some((id) => c.from.includes(id)) || c.from.startsWith('Prospective customer'), `${name}: ${c.from}`).toBe(true);
        expect(c.messages.length, name).toBeGreaterThan(0);
      }
      expect(missingTools(s, names(agent)), name).toEqual([]);
    }
  });
});
