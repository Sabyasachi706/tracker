# SplitPool — shared capital & expense splitter

A static web app (plain HTML/CSS/JS, no build step) that runs straight from **GitHub Pages**.
Friends pool money into a group, log what was spent, and the app splits everything **equally**
and tells everyone who pays whom.

The database is a single JSON file, [`data/db.json`](data/db.json). Every change is a **git commit**
whose message is the SQL-like statement that was run, so `git log data/db.json` is the full query log.

```
INSERT INTO expenses (id, groupId, description, amount, paidBy, …) VALUES ('E-PXNJ6B4T', 'EXP-BNSL9B', 'Petrol', 350.5, …)
UPDATE groups SET status='settled' WHERE id='EXP-BNSL9B'
DELETE FROM contributions WHERE id='C-TTUJJ7GF'
```

---

## How it works

| Piece | What it does |
|---|---|
| `index.html`, `css/`, `js/app.js` | The UI: log in/register, groups, expenses, pool money, balances, admin |
| `js/store.js` | The database layer. Reads `data/db.json`; writes it back as a commit through the GitHub Contents API. If two people save at once, it re-reads the latest file and re-applies the change, so nobody's edit is lost. |
| `js/split.js` | The split maths (in whole paise/cents so totals always add up) |
| `js/auth.js` | Passwords are hashed with PBKDF2-SHA256 (150 000 rounds, random salt). Only the hash is stored. |
| `scripts/gitdb.mjs` | Command-line SQL-like queries that edit `db.json` and `git commit` + `git push` |
| `.github/workflows/validate-db.yml` | Checks every push to `db.json` (valid JSON, no broken references, no negative amounts) |

### The split
- Members put money in two ways: **add money to the pool** (shared capital), or **pay an expense from their own pocket**.
- Each expense is marked *paid by Pool cash* or *paid by a member*, and can carry **several categories** (e.g. Hotel + Cab + Food). The expense list can be filtered by category, and *Spending by category* splits a multi-category expense evenly between its categories.
- **Advance**: tick *This is an advance* when you pay part of a bigger bill upfront (e.g. a hotel booking) and optionally enter the full bill. *Pending dues* shows what is still owed, and *Pay remaining* adds the balance payment linked to the advance. Only money actually paid is split.
- **Transfers**: *Record transfer* logs money handed from one member to another (or to/from the pool), e.g. "I sent Ravi ₹2,000 so he could pay the hotel", an advance given to someone to spend for the group, or paying back what you owe. The sender is credited and the receiver is charged. *Mark paid* on a "Who pays whom" line records a settle-up transfer in one click.
- **Equal share** = total spent ÷ number of members.
- **Balance** = pooled + paid personally + sent − received − equal share. Positive = gets money back, negative = owes.
- Cash still left in the pool goes back to the people who are owed first. **Who pays whom** lists the fewest transfers that settle everyone.
- When everyone has paid, the owner clicks **Mark settled & lock**.

### Roles
- **Superadmin**: the first account created. Can manage every user (promote, reset password, disable, delete) and every group.
- **Group owner**: whoever created the group. Can add/remove members, edit or delete any record in the group, and settle or delete it.
- **Member**: anyone who joined with the group's **Expense ID** (e.g. `EXP-7K2Q9M`). Can add expenses and contributions, and edit/delete their own.

---

## Deploy on GitHub (about 5 minutes)

1. **Create a repo** (e.g. `tracker`) and push this folder to the `main` branch:
   ```powershell
   git init -b main
   git add .
   git commit -m "SplitPool initial"
   git remote add origin https://github.com/<you>/tracker.git
   git push -u origin main
   ```
2. **Turn on Pages**: repo → *Settings → Pages* → Source: *Deploy from a branch* → `main` / `(root)`.
   The site appears at `https://<you>.github.io/tracker/`. The app detects the owner and repo from that address.
3. **Create a write key** (a fine-grained personal access token):
   GitHub → *Settings → Developer settings → Fine-grained tokens → Generate new token*
   - Repository access: **Only select repositories** → `tracker`
   - Permissions → Repository → **Contents: Read and write** (nothing else)
4. Open the site → **Settings** → paste the key → *Save & reconnect*.
5. **Register**. The first account becomes the **superadmin**.
   (Or create it from the command line: `node scripts/gitdb.mjs create-admin <username> "<Full Name>"`.)
6. Go to **Admin → Automatic access → Set up**. Paste the key once, choose an **invite code**, and confirm with your password.
   Then share only the invite code. New people enter it when they sign up. Existing members get the key automatically when they log in; members who joined before this was set up enter the invite code once.

### Automatic access (`data/keyring.json`)

The write key is never stored in plain text: the repo is public, so a plain key would be readable by anyone (and GitHub would revoke it).
Instead `data/keyring.json` holds only encrypted values (AES-256-GCM):

| Field | What it is |
|---|---|
| `token` | The GitHub write key, encrypted with a random *group key*. `null` when access is switched off. |
| `invite` | The group key, encrypted with the invite code (for new sign-ups). |
| `users` | One copy of the group key per member, encrypted with a key derived from that member's password (PBKDF2, 150 000 rounds). |

- **Log in** → your password unlocks your copy → the key is put in this browser. **Log out** removes it again.
- **Turn off access** (Admin page) sets `token` to `null`. Sign-ups stop, and every browser drops the key on its next visit.
- **Turn on / Replace the key** stores a new key. Everyone picks it up automatically.
- **Change invite code** stops the old code working for new sign-ups.
- **Reset access** makes a new group key. Every other member enters the new invite code once.

Limits to know:
- Anyone with the invite code can sign up and get write access. Treat the code like a password and change it if it spreads.
- The encrypted copies are public, so a weak member password could be guessed offline to recover the key. Use good passwords.
- Turning access off stops the app from handing out the key. Someone who copied the raw key out of their browser could still use it. For a hard stop, **delete the token on GitHub** and later turn access back on with a new one.

> Want to try it first? Open the site anywhere other than `github.io` (or pick *This browser only* in Settings).
> It runs in **local try-out mode** and keeps data in your browser only.

---

## Command-line queries (`scripts/gitdb.mjs`)

Requires Node 18+. Run from the repo folder. Each write does `git pull --rebase` → edit → `git commit` → `git push`.

```powershell
node scripts/gitdb.mjs "SELECT * FROM groups"
node scripts/gitdb.mjs "SELECT description, amount, paidBy FROM expenses WHERE groupId='EXP-BNSL9B' ORDER BY amount DESC LIMIT 10"
node scripts/gitdb.mjs "SELECT COUNT(*) FROM users"
node scripts/gitdb.mjs "INSERT INTO contributions (groupId, userId, amount, note) VALUES ('EXP-BNSL9B', 'U-RAVI0001', 500, 'cash')"
node scripts/gitdb.mjs "INSERT INTO expenses {\"groupId\":\"EXP-BNSL9B\",\"description\":\"Fuel\",\"amount\":800,\"paidBy\":\"pool\",\"category\":\"Transport\"}"
node scripts/gitdb.mjs "UPDATE expenses SET amount=650, categories=[\"Food\",\"Cab\"] WHERE id='E-PXNJ6B4T'"
node scripts/gitdb.mjs "INSERT INTO transfers (groupId, from, to, amount, purpose) VALUES ('EXP-BNSL9B', 'U-RAVI0001', 'U-MEERA001', 2000, 'expense')"
node scripts/gitdb.mjs "DELETE FROM expenses WHERE id='E-PXNJ6B4T'"
node scripts/gitdb.mjs balances EXP-BNSL9B      # balances + who pays whom
node scripts/gitdb.mjs create-admin asha "Asha Rao"
node scripts/gitdb.mjs reset-password ravi
node scripts/gitdb.mjs log                      # the query history
node scripts/gitdb.mjs validate
```

- `WHERE` supports `=`, `!=`, `>`, `<`, `>=`, `<=`, `LIKE 'a%'`, joined with `AND`.
- `DELETE` without `WHERE` is refused. Every write is checked for integrity first.
- Flags: `--no-push` (commit only), `--no-commit` (just write the file), `--db <path>`.
- Tables: `users`, `groups`, `contributions`, `expenses`, `transfers`.

## Data model (`data/db.json`)

```jsonc
{
  "users":         [{ "id": "U-…", "username": "asha", "name": "Asha Rao", "role": "superadmin|user", "salt": "…", "hash": "…", "disabled": false }],
  "groups":        [{ "id": "EXP-…", "name": "Goa trip", "currency": "INR", "ownerId": "U-…", "members": ["U-…"], "status": "open|settled" }],
  "contributions": [{ "id": "C-…", "groupId": "EXP-…", "userId": "U-…", "amount": 3000, "note": "UPI", "date": "2026-12-01", "createdBy": "U-…" }],
  "expenses":      [{ "id": "E-…", "groupId": "EXP-…", "description": "Hotel booking", "amount": 5000, "paidBy": "pool|U-…", "categories": ["Hotel", "Cab"],
                      "isAdvance": true, "totalCost": 12000, "date": "2026-12-02", "createdBy": "U-…" },
                    { "id": "E-…", "description": "Balance: Hotel booking", "amount": 7000, "advanceOf": "E-…", "…": "…" }],
  "transfers":     [{ "id": "T-…", "groupId": "EXP-…", "from": "U-…|pool", "to": "U-…|pool", "amount": 2000, "purpose": "expense|advance|settle|other", "note": "GPay", "date": "2026-12-03", "createdBy": "U-…" }]
}
```

---

## ⚠️ Security limits of a static, public site

A static site has no server, so be clear about what is and isn't protected:

- **All data is public.** Anyone can read `data/db.json` in a public repo, including names, amounts and password **hashes**. The hashes are salted and slow to crack, but weak passwords can still be guessed. Don't reuse a real password, and don't store anything sensitive. If that isn't acceptable, make the repo **private**. GitHub Pages from a private repo needs a paid plan, and then every reader needs a token too.
- **Permissions are enforced in the browser, not on a server.** The login and roles stop honest mistakes. They don't stop someone who has the write key from editing `db.json` directly. Only give the write key to people you trust. Git history keeps every change, so anything can be traced and reverted (`git revert <sha>`).
- **The write key lives in each person's browser** (localStorage) and is never committed. Use a fine-grained token scoped to this one repository with *Contents* permission only, and revoke it on GitHub if it leaks.
- Without a write key, the site is **read-only**. Visitors can browse but not change anything.

For real per-user server-side security, the next step is a small backend (for example a serverless function that holds the token and checks the session before it commits). The JSON + git design stays the same.
