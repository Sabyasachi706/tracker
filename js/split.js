// Split / settlement maths. Everything is computed in integer cents (paise)
// so totals always add up exactly.
//
// Model for one expense group:
//   • Members put money in two ways: a CONTRIBUTION to the shared pool
//     (capital), or PAYING an expense from their own pocket.
//   • An expense is paid either "from the pool" or by a member personally.
//     An ADVANCE is an expense paid upfront toward a bigger bill; only the
//     money actually paid counts until the rest is paid.
//   • A TRANSFER is money handed from one member to another (or to/from the
//     pool) — e.g. "I sent Ravi ₹2,000 so he could pay the hotel", or paying
//     back what you owe. The sender is credited, the receiver debited.
//   • Total spent is divided equally among all members (fair share).
//   • balance = contributed + paid personally + sent − received − fair share
//       > 0  → the member should get money back
//       < 0  → the member owes money
//   • Cash still sitting in the pool (capital − pool-paid expenses ± pool
//     transfers) is used first to pay back members who are owed.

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
  const transfers = (db.transfers || []).filter((t) => t.groupId === group.id);
  const sentBy = (id) => transfers.filter((t) => t.from === id).reduce((s, t) => s + cents(t.amount), 0);
  const recvBy = (id) => transfers.filter((t) => t.to === id).reduce((s, t) => s + cents(t.amount), 0);

  const capital = contribs.reduce((s, c) => s + cents(c.amount), 0);
  const spent = expenses.reduce((s, e) => s + cents(e.amount), 0);
  const poolSpent = expenses.filter((e) => e.paidBy === 'pool').reduce((s, e) => s + cents(e.amount), 0);
  const poolCash = capital - poolSpent + recvBy('pool') - sentBy('pool');

  // equal share with leftover cents spread over the first members
  const n = members.length || 1;
  const base = Math.floor(spent / n);
  const extra = spent - base * n;

  const rows = members.map((uid, i) => {
    const contributed = contribs.filter((c) => c.userId === uid).reduce((s, c) => s + cents(c.amount), 0);
    const paid = expenses.filter((e) => e.paidBy === uid).reduce((s, e) => s + cents(e.amount), 0);
    const sent = sentBy(uid);
    const received = recvBy(uid);
    const share = members.length ? base + (i < extra ? 1 : 0) : 0;
    return { userId: uid, contributed, paid, sent, received, put: contributed + paid, share, balance: contributed + paid + sent - received - share };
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
    rows: rows.map((r) => ({ ...r, contributed: fromCents(r.contributed), paid: fromCents(r.paid), sent: fromCents(r.sent), received: fromCents(r.received), put: fromCents(r.put), share: fromCents(r.share), balance: fromCents(r.balance) })),
    settlements,
    expenseCount: expenses.length,
    contributionCount: contribs.length,
    transferCount: transfers.length,
    advances: advanceStatus(expenses),
    due: fromCents(advanceStatus(expenses).reduce((s, a) => s + cents(a.due), 0)),
    byCategory: byCategory(expenses),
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

// ---- categories & advances ------------------------------------------------

/** Categories of an expense (older records stored a single `category`). */
export function categoriesOf(e) {
  const list = Array.isArray(e.categories) && e.categories.length ? e.categories : e.category ? [e.category] : ['Other'];
  return [...new Set(list.map((c) => (c === 'Stay' ? 'Hotel' : c)))];
}

/** Spending per category; an expense tagged with several categories is split evenly across them. */
export function byCategory(expenses) {
  const totals = {};
  for (const e of expenses) {
    const cats = categoriesOf(e);
    const total = cents(e.amount);
    const each = Math.floor(total / cats.length);
    cats.forEach((c, i) => { totals[c] = (totals[c] || 0) + each + (i < total - each * cats.length ? 1 : 0); });
  }
  return Object.entries(totals).map(([name, c]) => ({ name, amount: fromCents(c) })).sort((a, b) => b.amount - a.amount);
}

/** Advance payments: how much of each full bill is paid, and what is still due. */
export function advanceStatus(expenses) {
  return expenses
    .filter((e) => e.isAdvance)
    .map((e) => {
      const paid = cents(e.amount) + expenses.filter((x) => x.advanceOf === e.id).reduce((s, x) => s + cents(x.amount), 0);
      const total = cents(e.totalCost);
      return { id: e.id, description: e.description, paid: fromCents(paid), total: total ? fromCents(total) : null, due: total ? fromCents(Math.max(0, total - paid)) : 0 };
    });
}
