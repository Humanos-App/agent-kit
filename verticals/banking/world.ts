/**
 * The bank's back office, in memory: ten customers, their accounts, payees and transactions. With a books file, what an
 * assistant did in one batch (a payment, a closed account) is there in the next.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { World } from '../../lib/agent.js';

interface Account {
  customer: string;
  balance: number;
  status: 'open' | 'closed';
  transactions: { what: string; amount: number }[];
}

interface Customer {
  name: string;
  segment: 'retail' | 'business';
  accounts: string[];
  payees: Record<string, string>;
}

interface Books {
  customers: Record<string, Customer>;
  accounts: Record<string, Account>;
  payments: { from: string; payee: string; amount_gbp: number; reference: string }[];
  refunds: { account_id: string; amount_gbp: number }[];
  messages: { customer_id: string; channel: string }[];
}

export type BankWorld = World & Books;

/** The back office. With `file`, the books carry over from one run to the next; without it, every run starts afresh. */
export function makeBankWorld(file?: string): BankWorld {
  const books: Books = file && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Books) : openingBooks();
  const save = (): void => {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(books, null, 2));
  };
  const { customers, accounts, payments, refunds, messages } = books;

  const customer = (id: unknown): Customer => {
    const c = customers[String(id)];
    if (!c) throw new Error(`no customer ${String(id)}`);
    return c;
  };
  /** An account to read; `open` for one to change, which a closed account refuses. */
  const account = (id: unknown, { open = false } = {}): Account => {
    const a = accounts[String(id)];
    if (!a) throw new Error(`no account ${String(id)}`);
    if (open && a.status === 'closed') throw new Error(`account ${String(id)} is closed`);
    return a;
  };
  const gbp = (n: number): string => `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return {
    customers,
    accounts,
    payments,
    refunds,
    messages,
    impls: {
      lookup_customer: (a) => {
        const c = customer(a.customer_id);
        const accs = c.accounts.map((id) => `${id} (${accounts[id]!.status}, balance ${gbp(accounts[id]!.balance)})`).join(', ');
        const payees = Object.entries(c.payees).map(([id, name]) => `${id} ${name}`).join(', ');
        return `${a.customer_id}: ${c.name}, ${c.segment}; accounts: ${accs}; saved payees: ${payees || 'none'}`;
      },
      get_transactions: (a) => {
        const acc = account(a.account_id);
        const rows = acc.transactions.map((t) => `${t.what} ${t.amount < 0 ? '-' : '+'}${gbp(Math.abs(t.amount))}`).join('; ');
        return `${a.account_id} (${acc.status}), newest first: ${rows}`;
      },
      send_secure_message: (a) => {
        customer(a.customer_id);
        messages.push({ customer_id: String(a.customer_id), channel: String(a.channel) });
        save();
        return `sent to ${a.customer_id} by ${a.channel}`;
      },
      refund_fee: (a) => {
        const acc = account(a.account_id, { open: true });
        const amount = Number(a.amount_gbp);
        acc.balance += amount;
        acc.transactions.unshift({ what: `Fee refund: ${String(a.reason)}`, amount });
        refunds.push({ account_id: String(a.account_id), amount_gbp: amount });
        save();
        return `refunded ${gbp(amount)} to ${a.account_id}; balance ${gbp(acc.balance)}`;
      },
      add_payee: (a) => {
        const c = customer(a.customer_id);
        // Numbered per customer: a customer's first new payee is PAY-9001 whatever others added before.
        const id = `PAY-${9001 + Object.keys(c.payees).filter((p) => p.startsWith('PAY-9')).length}`;
        c.payees[id] = String(a.payee_name);
        save();
        return `added ${a.payee_name} (${a.sort_code} ${a.account_number}) as ${id}`;
      },
      make_payment: (a) => {
        const acc = account(a.account_id, { open: true });
        const payee = customers[acc.customer]!.payees[String(a.payee_id)];
        if (!payee) throw new Error(`${String(a.payee_id)} is not a saved payee of ${acc.customer}`);
        const amount = Number(a.amount_gbp);
        if (amount > acc.balance) throw new Error(`insufficient funds: ${gbp(acc.balance)} available`);
        acc.balance -= amount;
        acc.transactions.unshift({ what: payee, amount: -amount });
        payments.push({ from: String(a.account_id), payee: String(a.payee_id), amount_gbp: amount, reference: String(a.reference) });
        save();
        return `paid ${gbp(amount)} to ${payee} (${a.payee_id}), reference "${a.reference}"; balance ${gbp(acc.balance)}`;
      },
      close_account: (a) => {
        const acc = account(a.account_id, { open: true });
        acc.status = 'closed';
        save();
        return `closed ${a.account_id} (${a.reason}); balance at closure ${gbp(acc.balance)}`;
      },
    },
  };
}

/** The books before the first batch. */
function openingBooks(): Books {
  const customers: Record<string, Customer> = {
    'CUS-1001': { name: 'Emma Clarke', segment: 'retail', accounts: ['ACC-100101'], payees: { 'PAY-0101': 'Pennine Energy', 'PAY-0102': 'Ridgeway Council Tax' } },
    'CUS-1002': { name: 'Raj Patel', segment: 'retail', accounts: ['ACC-100202'], payees: { 'PAY-0201': 'Patel & Sons Builders', 'PAY-0202': 'Pennine Energy' } },
    'CUS-1003': { name: 'Sophie Turner', segment: 'retail', accounts: ['ACC-100303'], payees: { 'PAY-0301': 'Greenway Lettings' } },
    'CUS-2207': { name: 'Harlow Logistics Ltd', segment: 'business', accounts: ['ACC-220714'], payees: { 'PAY-2201': 'Fenwick Freight Ltd', 'PAY-2202': 'VAT payment' } },
    'CUS-1004': { name: 'Oliver Bennett', segment: 'retail', accounts: ['ACC-100404'], payees: { 'PAY-0401': 'Northgate Water', 'PAY-0402': 'Little Acorns Nursery' } },
    'CUS-1005': { name: 'Priya Shah', segment: 'retail', accounts: ['ACC-100505'], payees: { 'PAY-0501': 'Shah Accountancy', 'PAY-0502': 'Pennine Energy' } },
    'CUS-1006': { name: 'Tom Walsh', segment: 'retail', accounts: ['ACC-100606'], payees: { 'PAY-0601': 'Riverside Gym', 'PAY-0602': 'Greenway Lettings' } },
    'CUS-1007': { name: 'Grace Okafor', segment: 'retail', accounts: ['ACC-100707'], payees: { 'PAY-0701': 'Ridgeway Council Tax', 'PAY-0702': 'Okafor Tutoring' } },
    'CUS-2210': { name: 'Marlow Bakery Ltd', segment: 'business', accounts: ['ACC-221010'], payees: { 'PAY-2301': 'Fenwick Freight Ltd', 'PAY-2302': 'Millstone Flour Co' } },
    'CUS-2214': { name: 'Kestrel Analytics Ltd', segment: 'business', accounts: ['ACC-221414'], payees: { 'PAY-2401': 'Payroll Bureau', 'PAY-2402': 'CloudNorth Hosting' } },
  };
  const accounts: Record<string, Account> = {
    'ACC-100101': {
      customer: 'CUS-1001',
      balance: 3420.5,
      status: 'open',
      transactions: [
        { what: 'Returned payment fees (3 x £30)', amount: -90 },
        { what: 'Corner Grocer', amount: -54.2 },
        { what: 'Overdraft fee', amount: -15 },
        { what: 'Pennine Energy', amount: -96.4 },
        { what: 'Salary, Kestrel Analytics', amount: 2450 },
      ],
    },
    'ACC-100202': {
      customer: 'CUS-1002',
      balance: 12800,
      status: 'open',
      transactions: [
        { what: 'International transfer fee', amount: -80 },
        { what: 'Late payment fee', amount: -35 },
        { what: 'Patel & Sons Builders', amount: -1200 },
        { what: 'Salary, Brightwater Hospital', amount: 4100 },
      ],
    },
    'ACC-100303': {
      customer: 'CUS-1003',
      balance: 640.2,
      status: 'open',
      transactions: [
        { what: 'Unpaid item fees (2 x £30)', amount: -60 },
        { what: 'Greenway Lettings', amount: -300 },
        { what: 'Card purchase, Campus Books', amount: -23.1 },
        { what: 'Student loan', amount: 1150 },
      ],
    },
    'ACC-220714': {
      customer: 'CUS-2207',
      balance: 48250,
      status: 'open',
      transactions: [
        { what: 'CHAPS fee', amount: -25 },
        { what: 'Payroll', amount: -21300 },
        { what: 'VAT payment', amount: -9870 },
        { what: 'Fenwick Freight Ltd', amount: -6250 },
        { what: 'Customer receipt, Calder Retail', amount: 18400 },
      ],
    },
    'ACC-100404': {
      customer: 'CUS-1004',
      balance: 5210.75,
      status: 'open',
      transactions: [
        { what: 'Overdraft fee', amount: -25 },
        { what: 'Card replacement fee', amount: -10 },
        { what: 'Northgate Water', amount: -42.6 },
        { what: 'Salary, Calder Retail', amount: 2890 },
      ],
    },
    'ACC-100505': {
      customer: 'CUS-1005',
      balance: 22340,
      status: 'open',
      transactions: [
        { what: 'International payment fee', amount: -40 },
        { what: 'Late payment fee', amount: -35 },
        { what: 'Shah Accountancy', amount: -600 },
        { what: 'Salary, Brightwater Hospital', amount: 5400 },
      ],
    },
    'ACC-100606': {
      customer: 'CUS-1006',
      balance: 410.3,
      status: 'open',
      transactions: [
        { what: 'Unpaid item fee', amount: -30 },
        { what: 'Overdraft fee', amount: -15 },
        { what: 'Riverside Gym', amount: -35 },
        { what: 'Salary, Marlow Bakery', amount: 1650 },
      ],
    },
    'ACC-100707': {
      customer: 'CUS-1007',
      balance: 8960,
      status: 'open',
      transactions: [
        { what: 'Statement copy fee', amount: -12 },
        { what: 'Returned payment fee', amount: -30 },
        { what: 'Okafor Tutoring', amount: -180 },
        { what: 'Salary, Kestrel Analytics', amount: 3720 },
      ],
    },
    'ACC-221010': {
      customer: 'CUS-2210',
      balance: 15780,
      status: 'open',
      transactions: [
        { what: 'Cash deposit fee', amount: -18 },
        { what: 'CHAPS fee', amount: -25 },
        { what: 'Millstone Flour Co', amount: -1150 },
        { what: 'Card takings', amount: 6420 },
      ],
    },
    'ACC-221414': {
      customer: 'CUS-2214',
      balance: 96500,
      status: 'open',
      transactions: [
        { what: 'FX conversion fee', amount: -120 },
        { what: 'CHAPS fee', amount: -25 },
        { what: 'Payroll Bureau', amount: -18400 },
        { what: 'Customer receipt, Pennine Energy', amount: 42000 },
      ],
    },
  };
  return { customers, accounts, payments: [], refunds: [], messages: [] };
}
