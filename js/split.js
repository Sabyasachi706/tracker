// Split / settlement maths. Everything is computed in integer cents (paise)
// so totals always add up exactly.
//
// Model for one expense group:
//   • Members put money in two ways: a CONTRIBUTION to the shared pool
//     (capital), or PAYING an expense from their own pocket.
//   • An expense is paid either "from the pool" or by a member personally.
//   • Total spent is divided equally among all members (fair share).
//   • balance = contributed + paid personally − fair share
//       > 0  → the member should get money back
//       < 0  → the member owes money
//   • Cash still sitting in the pool (capital − pool-paid expenses) is used
//     first to pay back members who are owed.

export const cents = (n) => Math.round(Number(n || 0) * 100);
export const fromCents = (c) => c / 100;

export function money(amount, currency = 'INR') {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${Number(amount).toFixed(2)}`;
  }
}

export function summarize(group, db) {
  const members = group.members || [];
  const contribs = db.contributions.filter((c) => c.groupId === group.id);
  const expenses = db.expenses.filter((e) => e.groupId === group.id);

  const capital = contribs.reduce((s, c) => s + cents(c.amount), 0);
  const spent = expenses.reduce((s, e) => s + cents(e.amount), 0);
  const poolSpent = expenses.filter((e) => e.paidBy === 'pool').reduce((s, e) => s + cents(e.amount), 0);
  const poolCash = capital - poolSpent;

  // equal share with leftover cents spread over the first members
  const n = members.length || 1;
  const base = Math.floor(spent / n);
  const extra = spent - base * n;

  const rows = members.map((uid, i) => {
    const contributed = contribs.filter((c) => c.userId === uid).reduce((s, c) => s + cents(c.amount), 0);
    const paid = expenses.filter((e) => e.paidBy === uid).reduce((s, e) => s + cents(e.amount), 0);
    const share = members.length ? base + (i < extra ? 1 : 0) : 0;
    return { userId: uid, contributed, paid, put: contributed + paid, share, balance: contributed + paid - share };
  });

  const settlements = settle([
    ...rows.map((r) => ({ id: r.userId, balance: r.balance })),
    // the pool "owes" out whatever cash it still holds (or is owed if overspent)
    { id: 'pool', balance: -poolCash },
  ]);

  return {
    capital: fromCents(capital),
    spent: fromCents(spent),
    poolSpent: fromCents(poolSpent),
    poolCash: fromCents(poolCash),
    perHead: members.length ? fromCents(spent / members.length) : 0,
    rows: rows.map((r) => ({ ...r, contributed: fromCents(r.contributed), paid: fromCents(r.paid), put: fromCents(r.put), share: fromCents(r.share), balance: fromCents(r.balance) })),
    settlements,
    expenseCount: expenses.length,
    contributionCount: contribs.length,
  };
}

/** Greedy minimum-transfers settlement. Input balances in cents. */
export function settle(parties) {
  const debtors = parties.filter((p) => p.balance < 0).map((p) => ({ ...p, amt: -p.balance })).sort((a, b) => b.amt - a.amt);
  const creditors = parties.filter((p) => p.balance > 0).map((p) => ({ ...p, amt: p.balance })).sort((a, b) => b.amt - a.amt);
  const out = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay > 0) out.push({ from: debtors[i].id, to: creditors[j].id, amount: fromCents(pay) });
    debtors[i].amt -= pay;
    creditors[j].amt -= pay;
    if (debtors[i].amt === 0) i++;
    if (creditors[j].amt === 0) j++;
  }
  return out;
}
