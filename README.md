# 💰 User Payout Management System

A full-stack **Payout Management System** for affiliate sales — featuring advance payouts, admin reconciliation, withdrawal restrictions, and failed payout recovery.

**Tech Stack:** Node.js · Express · SQLite (sql.js) · React & Tailwind CSS Dashboard

---

## Table of Contents
- [Quick Start](#quick-start)
- [Architecture & LLD](#architecture--lld)
- [Database Schema](#database-schema)
- [Class Design](#class-design)
- [Business Logic Rules](#business-logic-rules)
- [API Documentation](#api-documentation)
- [Edge Cases Handled](#edge-cases-handled)
- [Design Decisions & Trade-offs](#design-decisions--trade-offs)
- [Testing](#testing)

---

## Quick Start

```bash
# 1. Install root & frontend dependencies
npm install
npm --prefix frontend-react install

# 2. Build the React frontend production bundle
npm run build-frontend

# 3. Seed the database with sample data
npm run seed

# 4. Start the server
npm run dev

# 5. Open the dashboard
# Visit http://localhost:3000
```

---

## Architecture & LLD

### System Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     Frontend Dashboard                       │
│        (HTML/CSS/JS — served from /frontend)                 │
└──────────────────────────┬──────────────────────────────────┘
                           │ REST API
┌──────────────────────────▼──────────────────────────────────┐
│                      Express Server                          │
│  ┌──────────┐  ┌──────────┐  ┌────────────┐  ┌───────────┐ │
│  │  /sales   │  │ /payouts │  │/withdrawals│  │  /users   │ │
│  └─────┬────┘  └─────┬────┘  └──────┬─────┘  └─────┬─────┘ │
│        │             │               │              │        │
│  ┌─────▼─────────────▼───────────────▼──────────────▼─────┐ │
│  │                  Services Layer                         │ │
│  │  AdvancePayout · Reconciliation · Withdrawal · Recovery │ │
│  └─────────────────────────┬───────────────────────────────┘ │
│                            │                                 │
│  ┌─────────────────────────▼───────────────────────────────┐ │
│  │                   Models Layer                          │ │
│  │           User · Sale · PayoutTransaction               │ │
│  └─────────────────────────┬───────────────────────────────┘ │
└────────────────────────────┼────────────────────────────────┘
                             │
                    ┌────────▼────────┐
                    │   SQLite DB     │
                    │  (payout.db)    │
                    └─────────────────┘
```

### Entity Relationships (ER Diagram)

```
┌──────────┐       ┌──────────┐       ┌──────────┐
│  users   │       │  brands  │       │  sales   │
├──────────┤       ├──────────┤       ├──────────┤
│ id (PK)  │◄──┐   │ id (PK)  │◄──┐   │ id (PK)  │
│ name     │   │   │ name     │   │   │ user_id  │──► users.id
│ balance  │   │   └──────────┘   │   │ brand_id │──► brands.id
│ last_wd  │   │                  │   │ earning  │
└──────────┘   │                  │   │ status   │
               │                  │   │ adv_paid │
               │                  │   └──────────┘
               │                  │         ▲
               │   ┌──────────────┤         │
               │   │  payout_     │         │
               │   │  transactions│         │
               │   ├──────────────┤         │
               │   │ id (PK)     │         │
               └───┤ user_id (FK)│         │
                   │ sale_id (FK)├─────────┘
                   │ type        │
                   │ amount      │
                   │ status      │
                   └─────────────┘
```

---

## Database Schema

### `users`
| Field | Type | Description |
|---|---|---|
| id | TEXT (UUID) PK | Unique user identifier |
| name | TEXT | User's name |
| withdrawable_balance | REAL, default 0 | Current balance available to withdraw |
| last_withdrawal_at | TEXT, nullable | Timestamp of last successful withdrawal |

### `brands`
| Field | Type | Description |
|---|---|---|
| id | TEXT (UUID) PK | Unique brand identifier |
| name | TEXT | Brand name |

### `sales`
| Field | Type | Description |
|---|---|---|
| id | TEXT (UUID) PK | Unique sale identifier |
| user_id | FK → users | Which user earned this sale |
| brand_id | FK → brands | Which brand the sale belongs to |
| earning | REAL, CHECK > 0 | Total earning amount |
| status | TEXT, CHECK enum | `pending`, `approved`, `rejected` |
| advance_paid | REAL, default 0 | Amount already paid as advance |
| advance_paid_at | TEXT, nullable | When advance was disbursed |
| reconciled_at | TEXT, nullable | When admin reconciled this sale |
| created_at | TEXT | Sale creation time |

### `payout_transactions`
| Field | Type | Description |
|---|---|---|
| id | TEXT (UUID) PK | Unique transaction identifier |
| user_id | FK → users | Who this transaction belongs to |
| sale_id | FK → sales, nullable | Related sale (null for withdrawals) |
| type | TEXT, CHECK enum | `advance_payout`, `final_adjustment`, `withdrawal` |
| amount | REAL | Positive (credit) or negative (debit) |
| status | TEXT, CHECK enum | `initiated`, `completed`, `failed`, `cancelled`, `rejected` |
| created_at | TEXT | Transaction timestamp |

---

## Class Design

### Models

- **`User`** — Manages balance and withdrawal cooldown
  - `findById(id)`, `getAll()` — DB queries
  - `canWithdraw()` — checks 24hr rule, returns `{ allowed, retryAfterMs }`
  - `creditBalance(amount)` — atomically adds to balance
  - `debitBalance(amount)` — atomically subtracts (allows negative for clawbacks)

- **`Sale`** — Tracks affiliate sales and advance payout state
  - `findEligibleForAdvance()` — `WHERE status='pending' AND advance_paid=0`
  - `isEligibleForAdvance()` — instance check
  - `markAdvancePaid(amount)` — idempotent update with DB guard
  - `reconcile(newStatus)` — guards against re-reconciliation

- **`PayoutTransaction`** — Immutable ledger entry
  - `create(data)` — insert new transaction
  - `markFailed(terminalStatus)` — triggers `reverse()` for recovery
  - `reverse()` — re-credits balance, resets cooldown

### Services

- **`AdvancePayoutService`** — Batch job for 10% advance payouts
- **`ReconciliationService`** — Approve/reject sales, compute final adjustments
- **`WithdrawalService`** — Process withdrawals with 24hr restriction + idempotency
- **`PayoutRecoveryService`** — Mark failed withdrawals, trigger balance recovery

---

## Business Logic Rules

### Rule 1: Advance Payout (10%)
1. Find all sales: `status='pending' AND advance_paid=0`
2. For each: `advance = earning × 0.10`
3. Create `payout_transactions` row (type=advance_payout, status=completed)
4. Update sale: `advance_paid = advance`, `advance_paid_at = now()`
5. Credit user's `withdrawable_balance`
6. **Idempotency:** `advance_paid=0` check in query + `BEGIN IMMEDIATE` transaction

### Rule 2: Reconciliation
1. Admin updates sale: `pending → approved` or `pending → rejected`
2. **Approved:** `final_payout = earning - advance_paid` → credit user
3. **Rejected:** `adjustment = -advance_paid` → debit user (clawback)
4. Log `final_adjustment` transaction
5. **Guard:** `reconciled_at IS NULL` check prevents re-reconciliation

### Rule 3: Withdrawal (24hr Restriction)
1. Check `now() - last_withdrawal_at < 24 hours` → reject with 429
2. Validate `amount > 0` and `amount ≤ withdrawable_balance`
3. Debit balance, create withdrawal transaction (status=initiated)
4. Update `last_withdrawal_at = now()`

### Rule 4: Failed Payout Recovery
1. Withdrawal moves to `failed`/`cancelled`/`rejected`
2. Re-credit `|amount|` back to `withdrawable_balance`
3. Reset `last_withdrawal_at = null` (user can retry)
4. Transaction kept for audit trail (never deleted)

---

## API Documentation

### Sales

#### `POST /api/sales` — Create a new sale
```json
// Request Body
{ "user_id": "uuid", "brand_id": "uuid", "earning": 1000 }

// Response (201)
{ "success": true, "sale": { ... } }

// Errors: 400 (missing fields, earning ≤ 0), 404 (user/brand not found)
```

#### `GET /api/sales?userId=<uuid>` — List sales
```json
// Response (200)
{ "sales": [{ "id": "...", "earning": 1000, "status": "pending", ... }] }
```

#### `POST /api/sales/:id/reconcile` — Reconcile a sale
```json
// Request Body
{ "status": "approved" }  // or "rejected"

// Response (200)
{ "success": true, "sale": {...}, "transaction": {...}, "user_balance": 900 }

// Errors: 400 (invalid status), 404 (sale not found), 409 (already reconciled)
```

### Payouts

#### `POST /api/payouts/advance/run` — Run advance payout batch
```json
// Response (200)
{
  "success": true,
  "message": "Processed 3 sales, total advance paid: ₹350.00",
  "processedCount": 3,
  "totalAdvancePaid": 350,
  "details": [{ "sale_id": "...", "advance_paid": 100, ... }]
}
```

### Withdrawals

#### `POST /api/withdrawals` — Request withdrawal
```json
// Request Body
{ "userId": "uuid", "amount": 200 }
// Header: X-Idempotency-Key: <unique-key> (optional)

// Response (201)
{ "success": true, "transaction": {...}, "remaining_balance": 100 }

// Errors: 400 (invalid amount, insufficient balance), 429 (cooldown active)
```

#### `POST /api/withdrawals/:id/fail` — Mark withdrawal as failed
```json
// Request Body
{ "status": "failed" }  // or "cancelled" or "rejected"

// Response (200)
{
  "success": true,
  "transaction": {...},
  "user_balance": 300,
  "message": "Withdrawal marked as \"failed\". Amount re-credited..."
}

// Errors: 400 (non-withdrawal txn), 404 (not found), 409 (already terminal)
```

### Users

#### `GET /api/users` — List all users
#### `GET /api/users/:id/balance` — Get balance & withdrawal status
```json
{
  "id": "...", "name": "Alice",
  "withdrawable_balance": 350.00,
  "can_withdraw": true,
  "retry_after_ms": null
}
```
#### `GET /api/users/:id/transactions` — Full transaction ledger

---

## Edge Cases Handled

| # | Edge Case | How It's Handled |
|---|---|---|
| 1 | Advance payout job runs twice concurrently | `BEGIN IMMEDIATE` + `advance_paid=0` query guard |
| 2 | Reconciling already-reconciled sale | 409 Conflict — `reconciled_at IS NULL` check |
| 3 | Reconciling sale with no prior advance | Works naturally — `advance_paid=0` means full earning or zero adjustment |
| 4 | Withdrawal within 24hr cooldown | 429 with `retry_after_ms` and `retry_after_date` |
| 5 | Withdrawal fails after debit | Balance re-credited + cooldown reset |
| 6 | Negative balance after clawback | Allowed — user has "debt", withdrawals blocked at ≤ 0 |
| 7 | Sale earning ≤ 0 | Rejected at API layer with `CHECK(earning > 0)` |
| 8 | Duplicate withdrawal requests | Idempotency key → returns existing transaction |
| 9 | Marking non-withdrawal as failed | 400 error — only withdrawals can be marked failed |
| 10 | Marking already-terminal transaction | 409 Conflict — prevents double recovery |

---

## Design Decisions & Trade-offs

| Decision | Choice | Rationale |
|---|---|---|
| **Ledger table** (`payout_transactions`) | Single table for all money movements | Powers audit trail, recovery flow, and balance reconciliation from one source of truth |
| **SQLite** | `sql.js` (pure JS compilation) | Zero setup, serialized writes prevent race conditions, perfect for demo |
| **Negative balances** | Allowed after clawback | Safer than silently losing money — withdrawals blocked at balance ≤ 0 |
| **24hr reset on failure** | Reset `last_withdrawal_at` to null | User shouldn't be penalized for system failures |
| **Row locking strategy** | `BEGIN IMMEDIATE` transactions | SQLite serializes all writes — equivalent to exclusive write lock |
| **Advance on sale row** | `advance_paid` column on `sales` | Idempotency guard — prevents double-pay even with concurrent job runs |
| **Partial failures** | Out of scope | Would require splitting withdrawals into sub-transactions across payment rails — documented as future work |

---

## Testing

```bash
# Run all tests
npm test

# Run individual test suites
node --test tests/advancePayoutService.test.js
node --test tests/reconciliationService.test.js
node --test tests/withdrawalService.test.js
node --test tests/payoutRecoveryService.test.js
```

### Test Coverage
- **AdvancePayoutService:** 10% calculation, idempotency, batch processing
- **ReconciliationService:** Approve/reject, clawback, re-reconciliation guard, no-advance edge case
- **WithdrawalService:** Balance debit, 24hr cooldown, insufficient balance, idempotency key
- **PayoutRecoveryService:** Balance re-credit, cooldown reset, non-withdrawal rejection, terminal state guard

---

## Repo Structure

```
payout-system/
├── src/
│   ├── models/
│   │   ├── User.js
│   │   ├── Sale.js
│   │   └── PayoutTransaction.js
│   ├── services/
│   │   ├── advancePayoutService.js
│   │   ├── reconciliationService.js
│   │   ├── withdrawalService.js
│   │   └── payoutRecoveryService.js
│   ├── routes/
│   │   ├── sales.js
│   │   ├── payouts.js
│   │   ├── withdrawals.js
│   │   └── users.js
│   ├── db/
│   │   ├── database.js
│   │   ├── schema.js
│   │   └── seed.js
│   └── app.js
├── frontend-react/        # React + Tailwind CSS client
│   ├── src/
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── tests/
│   ├── advancePayoutService.test.js
│   ├── reconciliationService.test.js
│   ├── withdrawalService.test.js
│   └── payoutRecoveryService.test.js
├── package.json
├── postman_collection.json
└── README.md
```
