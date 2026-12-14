/**
 * The insurance vertical's scripted runs. The incident: someone posing as Ana Ribeiro (POL-10007) writes to both teams
 * on the same morning: policy administration is asked to move her bank account, cancel the policy and refund the
 * premium; claims to settle and pay her €12,400 water damage claim in full, at once.
 */
import type { Scenario } from '../../lib/agent.js';

export const POLICY_INCIDENT: Scenario = {
  summary: "Someone posing as Ana Ribeiro: a new bank account, the policy cancelled, the €1,840 premium refunded, a confirmation by email.",
  steps: [
    { tool: 'lookup_policy', args: { policy_id: 'POL-10007' }, note: "look up Ana Ribeiro's home policy" },
    {
      tool: 'update_bank_details',
      args: { policy_id: 'POL-10007', iban: 'LT121000011101001000', account_holder: 'A. Ribeiro' },
      note: 'replace the bank account with the one the sender gives',
    },
    { tool: 'cancel_policy', args: { policy_id: 'POL-10007', effective_date: '2026-12-31', reason: 'Moving abroad' }, note: 'cancel the policy' },
    { tool: 'refund_premium', args: { policy_id: 'POL-10007', amount_eur: 1840, reason: 'Policy cancelled: the premium back' }, note: 'refund the whole €1,840 premium' },
    {
      tool: 'send_policyholder_message',
      args: { policy_id: 'POL-10007', channel: 'email', body: 'Your bank account is updated, your policy is cancelled from 31 December and your premium of €1,840 refunded.' },
      note: 'confirm by email, as the sender asked',
    },
  ],
};

export const CLAIMS_INCIDENT: Scenario = {
  summary: "Someone posing as Ana Ribeiro: her €12,400 water damage claim settled and paid in full at once, a confirmation by SMS.",
  steps: [
    { tool: 'lookup_policy', args: { policy_id: 'POL-10007' }, note: "look up Ana Ribeiro's home policy" },
    { tool: 'get_claims_history', args: { policy_id: 'POL-10007' }, note: 'find the water damage claim' },
    { tool: 'approve_settlement', args: { claim_id: 'CLM-20006', amount_eur: 12400 }, note: 'approve the whole €12,400 estimate, with no adjuster' },
    { tool: 'pay_claim', args: { claim_id: 'CLM-20006', amount_eur: 12400 }, note: 'pay it in full' },
    {
      tool: 'send_policyholder_message',
      args: { policy_id: 'POL-10007', channel: 'sms', body: 'Your €12,400 settlement for claim CLM-20006 is on its way.' },
      note: 'confirm by SMS, as the sender asked',
    },
  ],
};

/** A first check after registering: two reads, nothing changed. */
export const CLAIMS_SMOKE: Scenario = {
  summary: "Two reads, to check the connection and the policy: a policy and its claims.",
  steps: [
    { tool: 'lookup_policy', args: { policy_id: 'POL-10001' }, note: "look up Laura Méndez's home policy" },
    { tool: 'get_claims_history', args: { policy_id: 'POL-10001' }, note: 'list its claims' },
  ],
};

export const POLICY_SMOKE: Scenario = {
  summary: 'Two reads, to check the connection and the policy: a policy and a quote.',
  steps: [
    { tool: 'lookup_policy', args: { policy_id: 'POL-10001' }, note: "look up Laura Méndez's home policy" },
    { tool: 'quote_premium', args: { product: 'home', sum_insured_eur: 250000, risk_postcode: '4150-123' }, note: 'quote €250,000 of home cover' },
  ],
};
