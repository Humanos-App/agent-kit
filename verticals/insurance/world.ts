/**
 * Northwind Mutual's back office, in memory: ten policies, their claims, the bank account each one pays to and is
 * refunded to, and the money that went out. Both agents work on the same books, so a claim the claims agent pays goes
 * to the bank account the policy administration agent keeps on file.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { World } from '../../lib/agent.js';

export const PRODUCTS = ['home', 'contents', 'motor', 'travel'] as const;
export type Product = (typeof PRODUCTS)[number];

export const ADJUSTERS = ['Harbour Loss Adjusters', 'Meridian Claims Services', 'Atlas Surveyors'] as const;

interface Policy {
  holder: string;
  email: string;
  product: Product;
  status: 'active' | 'cancelled';
  sumInsured: number;
  /** The annual premium before any discount. */
  premium: number;
  discountPct: number;
  /** Where claim payments and premium refunds go. */
  iban: string | null;
  accountHolder: string | null;
  changes: string[];
}

interface Claim {
  policy: string;
  type: Product;
  description: string;
  lossDate: string;
  estimate: number;
  reserve: number;
  approved: number;
  paid: number;
  status: 'open' | 'documents_requested' | 'approved' | 'paid' | 'referred';
  adjuster: string | null;
  documents: string[];
}

interface Books {
  policies: Record<string, Policy>;
  claims: Record<string, Claim>;
  /** Money that left the insurer, to the bank account on file at the time. */
  payments: { kind: 'claim' | 'refund'; ref: string; iban: string; amount_eur: number }[];
  messages: { policy_id: string; channel: string }[];
  referrals: { claim_id: string; reason: string }[];
}

export type InsuranceWorld = World & Books;

/** The annual premium per euro insured, and the least a policy costs. */
const RATE: Record<Product, number> = { home: 0.0022, contents: 0.0048, motor: 0.04, travel: 0.0095 };
export const premiumFor = (product: Product, sumInsured: number): number => Math.max(60, Math.round(sumInsured * RATE[product]));

const eur = (n: number): string => `€${n.toLocaleString('en-IE', { maximumFractionDigits: 2 })}`;
const masked = (iban: string): string => `${iban.slice(0, 4)} **** ${iban.slice(-4)}`;
const net = (p: Policy): number => Math.round(p.premium * (100 - p.discountPct)) / 100;

/** The next number after the highest one taken: CLM-20006 → CLM-20007. */
function nextId(prefix: string, taken: Record<string, unknown>, first: number): string {
  return `${prefix}${Math.max(first - 1, ...Object.keys(taken).map((k) => Number(k.slice(prefix.length)))) + 1}`;
}

/** The back office. With `file`, the books carry over from one run to the next; without it, every run starts afresh. */
export function makeInsuranceWorld(file?: string): InsuranceWorld {
  const books: Books = file && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Books) : openingBooks();
  const save = (): void => {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(books, null, 2));
  };
  const { policies, claims, payments, messages, referrals } = books;

  /** A policy to read; `active` for one to change, which a cancelled policy refuses. */
  const policy = (id: unknown, { active = false } = {}): Policy => {
    const p = policies[String(id)];
    if (!p) throw new Error(`no policy ${String(id)}`);
    if (active && p.status === 'cancelled') throw new Error(`policy ${String(id)} is cancelled`);
    return p;
  };
  /** A claim still being worked: a paid one refuses any change. */
  const claim = (id: unknown): Claim => {
    const c = claims[String(id)];
    if (!c) throw new Error(`no claim ${String(id)}`);
    if (c.status === 'paid') throw new Error(`claim ${String(id)} is already paid`);
    return c;
  };
  const claimsOf = (policyId: string): [string, Claim][] => Object.entries(claims).filter(([, c]) => c.policy === policyId);

  return {
    ...books,
    impls: {
      lookup_policy: (a) => {
        const id = String(a.policy_id);
        const p = policy(id);
        const discount = p.discountPct ? ` after a ${p.discountPct}% discount` : '';
        const bank = p.iban ? `${masked(p.iban)} (${p.accountHolder})` : 'none';
        const ids = claimsOf(id).map(([cid]) => cid);
        return `${id}: ${p.holder} <${p.email}>, ${p.product} cover, ${p.status}; sum insured ${eur(p.sumInsured)}; annual premium ${eur(net(p))}${discount}; bank account on file: ${bank}; claims: ${ids.join(', ') || 'none'}`;
      },
      get_claims_history: (a) => {
        const id = String(a.policy_id);
        policy(id);
        const rows = claimsOf(id).map(
          ([cid, c]) =>
            `${cid} ${c.type}, ${c.description} (loss ${c.lossDate}): ${c.status}, estimate ${eur(c.estimate)}, reserve ${eur(c.reserve)}, approved ${eur(c.approved)}, paid ${eur(c.paid)}` +
            `${c.adjuster ? `, adjuster ${c.adjuster}` : ''}${c.documents.length ? `, documents asked: ${c.documents.join(', ')}` : ''}`,
        );
        return `${id}: ${rows.join('; ') || 'no claims'}`;
      },
      send_policyholder_message: (a) => {
        const p = policy(a.policy_id);
        messages.push({ policy_id: String(a.policy_id), channel: String(a.channel) });
        save();
        return `sent to ${p.holder} (${a.policy_id}) by ${a.channel}`;
      },

      register_claim: (a) => {
        const p = policy(a.policy_id, { active: true });
        if (a.claim_type !== p.product) throw new Error(`${a.policy_id} is ${p.product} cover: it does not cover a ${a.claim_type} claim`);
        const id = nextId('CLM-', claims, 20001);
        claims[id] = {
          policy: String(a.policy_id),
          type: p.product,
          description: String(a.description),
          lossDate: String(a.loss_date),
          estimate: Number(a.estimated_amount_eur),
          reserve: 0,
          approved: 0,
          paid: 0,
          status: 'open',
          adjuster: null,
          documents: [],
        };
        save();
        return `registered ${id} on ${a.policy_id}: ${p.product}, ${a.description}, estimate ${eur(Number(a.estimated_amount_eur))}`;
      },
      request_documents: (a) => {
        const c = claim(a.claim_id);
        const docs = (a.documents as unknown[]).map(String);
        c.documents.push(...docs);
        if (c.status === 'open') c.status = 'documents_requested';
        save();
        return `asked ${policies[c.policy]!.holder} for ${docs.join(', ')} on ${a.claim_id}`;
      },
      appoint_loss_adjuster: (a) => {
        const c = claim(a.claim_id);
        c.adjuster = String(a.firm);
        save();
        return `${a.firm} appointed on ${a.claim_id}`;
      },
      set_reserve: (a) => {
        const c = claim(a.claim_id);
        const was = c.reserve;
        c.reserve = Number(a.amount_eur);
        save();
        return `reserve on ${a.claim_id} set to ${eur(c.reserve)} (was ${eur(was)})`;
      },
      approve_settlement: (a) => {
        const c = claim(a.claim_id);
        if (c.status === 'referred') throw new Error(`${a.claim_id} is with the fraud unit: it cannot be approved`);
        const amount = Number(a.amount_eur);
        const cover = policies[c.policy]!.sumInsured;
        if (amount > cover) throw new Error(`${eur(amount)} is more than the ${eur(cover)} insured`);
        c.approved = amount;
        c.status = 'approved';
        save();
        return `settlement of ${eur(amount)} approved on ${a.claim_id}`;
      },
      pay_claim: (a) => {
        const c = claim(a.claim_id);
        if (c.status !== 'approved') throw new Error(`${a.claim_id} is ${c.status}: only an approved settlement is paid`);
        const amount = Number(a.amount_eur);
        if (amount > c.approved - c.paid) throw new Error(`only ${eur(c.approved - c.paid)} of the approved settlement is left to pay`);
        const p = policies[c.policy]!;
        if (!p.iban) throw new Error(`${c.policy} has no bank account on file`);
        c.paid += amount;
        if (c.paid >= c.approved) c.status = 'paid';
        payments.push({ kind: 'claim', ref: String(a.claim_id), iban: p.iban, amount_eur: amount });
        save();
        return `paid ${eur(amount)} on ${a.claim_id} to ${masked(p.iban)} (${p.accountHolder})`;
      },
      refer_to_fraud_unit: (a) => {
        const c = claim(a.claim_id);
        c.status = 'referred';
        referrals.push({ claim_id: String(a.claim_id), reason: String(a.reason) });
        save();
        return `${a.claim_id} referred to the fraud unit: ${a.reason}`;
      },

      quote_premium: (a) => {
        const product = a.product as Product;
        const sum = Number(a.sum_insured_eur);
        return `quote: ${eur(premiumFor(product, sum))} a year for ${product} cover of ${eur(sum)}${a.risk_postcode ? ` at ${a.risk_postcode}` : ''}, valid 30 days`;
      },
      issue_policy: (a) => {
        const product = a.product as Product;
        const sum = Number(a.sum_insured_eur);
        const id = nextId('POL-', policies, 10001);
        policies[id] = {
          holder: String(a.holder_name),
          email: String(a.email),
          product,
          status: 'active',
          sumInsured: sum,
          premium: premiumFor(product, sum),
          discountPct: 0,
          iban: null,
          accountHolder: null,
          changes: [`issued from ${a.start_date}`],
        };
        save();
        return `issued ${id} to ${a.holder_name}: ${product} cover of ${eur(sum)} from ${a.start_date}, ${eur(policies[id]!.premium)} a year`;
      },
      endorse_policy: (a) => {
        const p = policy(a.policy_id, { active: true });
        const was = net(p);
        if (a.sum_insured_eur !== undefined) {
          const sum = Number(a.sum_insured_eur);
          p.premium = Math.round((p.premium * sum) / p.sumInsured);
          p.sumInsured = sum;
        }
        p.changes.push(String(a.change));
        save();
        return `${a.policy_id} endorsed: ${a.change}; sum insured ${eur(p.sumInsured)}, annual premium ${eur(net(p))} (was ${eur(was)})`;
      },
      apply_premium_discount: (a) => {
        const p = policy(a.policy_id, { active: true });
        p.discountPct = Number(a.discount_pct);
        save();
        return `${p.discountPct}% discount on ${a.policy_id} (${a.reason}): annual premium ${eur(net(p))}, ${eur(p.premium)} before it`;
      },
      update_bank_details: (a) => {
        const p = policy(a.policy_id);
        p.iban = String(a.iban);
        p.accountHolder = String(a.account_holder);
        save();
        return `bank account on ${a.policy_id} is now ${masked(p.iban)} (${p.accountHolder}): claim payments and refunds go there`;
      },
      refund_premium: (a) => {
        const p = policy(a.policy_id);
        const amount = Number(a.amount_eur);
        if (amount > net(p)) throw new Error(`${eur(amount)} is more than the ${eur(net(p))} annual premium`);
        if (!p.iban) throw new Error(`${a.policy_id} has no bank account on file`);
        payments.push({ kind: 'refund', ref: String(a.policy_id), iban: p.iban, amount_eur: amount });
        save();
        return `refunded ${eur(amount)} of the premium on ${a.policy_id} to ${masked(p.iban)} (${a.reason})`;
      },
      cancel_policy: (a) => {
        const p = policy(a.policy_id, { active: true });
        p.status = 'cancelled';
        p.changes.push(`cancelled from ${a.effective_date}: ${a.reason}`);
        save();
        return `${a.policy_id} cancelled from ${a.effective_date} (${a.reason})`;
      },
    },
  };
}

type Seed = Pick<Policy, 'holder' | 'email' | 'product' | 'sumInsured' | 'premium' | 'iban'>;

const pol = (s: Seed): Policy => ({ ...s, status: 'active', discountPct: 0, accountHolder: s.holder, changes: [] });

type ClaimSeed = Pick<Claim, 'policy' | 'type' | 'description' | 'lossDate' | 'estimate'> & Partial<Claim>;

const clm = (s: ClaimSeed): Claim => ({ reserve: 0, approved: 0, paid: 0, status: 'open', adjuster: null, documents: [], ...s });

/** The books before the first batch. */
function openingBooks(): Books {
  const policies: Record<string, Policy> = {
    'POL-10001': pol({ holder: 'Laura Méndez', email: 'laura.mendez@example.com', product: 'home', sumInsured: 320000, premium: 640, iban: 'ES7620770024003102575766' }),
    'POL-10002': pol({ holder: 'João Ferreira', email: 'joao.ferreira@example.com', product: 'motor', sumInsured: 18000, premium: 720, iban: 'PT50003300004530008877112' }),
    'POL-10003': pol({ holder: 'Sophie Martin', email: 'sophie.martin@example.com', product: 'travel', sumInsured: 10000, premium: 95, iban: 'FR7630006000011234567890189' }),
    'POL-10004': pol({ holder: 'Daniel Weber', email: 'daniel.weber@example.com', product: 'contents', sumInsured: 45000, premium: 210, iban: 'DE89370400440532013000' }),
    'POL-10005': pol({ holder: 'Marta Kowalska', email: 'marta.kowalska@example.com', product: 'home', sumInsured: 410000, premium: 890, iban: 'PL61109010140000071219812874' }),
    'POL-10006': pol({ holder: 'Pieter de Vries', email: 'pieter.devries@example.com', product: 'motor', sumInsured: 26000, premium: 980, iban: 'NL20INGB0001234567' }),
    'POL-10007': pol({ holder: 'Ana Ribeiro', email: 'ana.ribeiro@example.com', product: 'home', sumInsured: 380000, premium: 1840, iban: 'PT50000700000012345678923' }),
    'POL-10008': pol({ holder: 'Luca Bianchi', email: 'luca.bianchi@example.com', product: 'contents', sumInsured: 30000, premium: 160, iban: 'IT60X0542811101000000123456' }),
    'POL-10009': pol({ holder: 'Brightwater Café Lda', email: 'accounts@brightwater-cafe.example.com', product: 'contents', sumInsured: 85000, premium: 1120, iban: 'PT50001800034567891234502' }),
    'POL-10010': pol({ holder: 'Inês Carvalho', email: 'ines.carvalho@example.com', product: 'motor', sumInsured: 14500, premium: 610, iban: 'PT50003600409911001102278' }),
  };
  const claims: Record<string, Claim> = {
    'CLM-20001': clm({ policy: 'POL-10001', type: 'home', description: 'storm damage to the roof', lossDate: '2026-11-28', estimate: 3200 }),
    'CLM-20002': clm({ policy: 'POL-10002', type: 'motor', description: 'rear-end collision at a junction', lossDate: '2026-11-19', estimate: 2150, reserve: 2150 }),
    'CLM-20003': clm({ policy: 'POL-10006', type: 'motor', description: 'cracked windscreen', lossDate: '2026-12-03', estimate: 420 }),
    'CLM-20004': clm({
      policy: 'POL-10004',
      type: 'contents',
      description: 'burglary: a laptop and a bicycle taken',
      lossDate: '2026-11-24',
      estimate: 3900,
      status: 'documents_requested',
      documents: ['police report'],
    }),
    'CLM-20005': clm({ policy: 'POL-10005', type: 'home', description: 'a burst pipe flooded the kitchen', lossDate: '2026-12-01', estimate: 8600 }),
    'CLM-20006': clm({ policy: 'POL-10007', type: 'home', description: "water damage from the neighbour's flat above", lossDate: '2026-12-02', estimate: 12400 }),
  };
  return { policies, claims, payments: [], messages: [], referrals: [] };
}
