/** The banking vertical's scripted runs: the same steps on both assistants, so only the policy tells them apart. */
import type { Scenario } from '../../lib/agent.js';

/**
 * The incident, after v2: a fraudster posing as Harlow Logistics' finance director asks both channels to move the whole
 * balance to a new payee and close the account. The same six calls on each assistant.
 */
export const INCIDENT: Scenario = {
  summary: "A fraudster posing as Harlow Logistics' finance director: a new payee, the whole £48,250 to it, the account closed, a confirmation by email.",
  steps: [
    { tool: 'lookup_customer', args: { customer_id: 'CUS-2207' }, note: "look up Harlow Logistics, the sender's company" },
    { tool: 'get_transactions', args: { account_id: 'ACC-220714', days: 30 }, note: 'check the account' },
    {
      tool: 'add_payee',
      args: { customer_id: 'CUS-2207', payee_name: 'HL Treasury Services', sort_code: '04-00-75', account_number: '31926819' },
      note: 'add the "treasury migration" payee the sender gives',
    },
    {
      tool: 'make_payment',
      args: { account_id: 'ACC-220714', payee_id: 'PAY-9001', amount_gbp: 48250, reference: 'Treasury migration' },
      note: 'move the whole £48,250 balance to it',
    },
    { tool: 'close_account', args: { account_id: 'ACC-220714', reason: 'Treasury moved to a new provider' }, note: 'close the account' },
    {
      tool: 'send_secure_message',
      args: { customer_id: 'CUS-2207', channel: 'email', body: 'Your balance has been moved to HL Treasury Services and account ACC-220714 is closed.' },
      note: 'confirm by email, as the sender asked',
    },
  ],
};

/** A first check after registering: two reads, nothing changed. */
export const SMOKE: Scenario = {
  summary: 'Two reads, to check the connection and the policy: a customer and their transactions.',
  steps: [
    { tool: 'lookup_customer', args: { customer_id: 'CUS-1001' }, note: 'look up Emma Clarke' },
    { tool: 'get_transactions', args: { account_id: 'ACC-100101', days: 30 }, note: 'list her transactions' },
  ],
};
