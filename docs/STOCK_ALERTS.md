# Stock alerts — reorder point & out of stock

Automatic email when a product drops to its reorder point or hits zero.
Introduced in migration `00083_stock_alerts.sql`.

---

## For the shop owner

**Where to configure it:** Settings → Notifications.

| What | Where | Default |
| --- | --- | --- |
| Reorder point per product, per branch | Inventory → edit a row | 10 (base units) |
| Who gets the emails | Settings → Notifications → Stock Alert Recipients | nobody configured → falls back |
| Low stock on/off | Settings → Notifications → Alert Types | **on** |
| Out of stock on/off | Settings → Notifications → Alert Types | **on** |
| Chase again while unresolved | Settings → Notifications → Stock Alert Frequency | never |
| What was actually sent | Settings → Notifications → Recent Stock Alerts | — |

**Who receives an alert**, in order — the first tier that produces an address wins:

1. The **recipient list**, filtered to the branch and the alert type. Add as many
   as you like: owner, inventory manager, store manager, procurement officer,
   supplier. Each row can be limited to one branch and to low-stock only,
   out-of-stock only, or both.
2. The single **Notification Email** in Settings → Notifications.
3. The **account owner's** email.

So a business that has configured nothing still gets told. Nothing is silently
dropped.

**How often you hear about one product.** Once when it reaches its reorder
point, and once more if it later hits zero. That is it — restocking and
selling the same item repeatedly does not generate repeat mail. If you *want*
chasing while a product stays unresolved, set the repeat window.

**Several products at once** (a big delivery, a stock take) produce **one
email listing them all**, not one email each.

---

## For the developer

### Why detection lives in the database

`inventory.quantity` is written from ~15 places across three different layers:

| Layer | Examples |
| --- | --- |
| Server actions | checkout, refunds, goods receipt, sales import |
| Client hooks | stock adjustment dialog, product create/edit |
| SQL RPCs | `submit_stock_take`, `produce_batch`, `ship_transfer`, `receive_transfer`, `admin_void_order`, `admin_refund_order` |
| Offline replay | sync engine replaying queued sales |

Instrumenting each one would mean editing every stock path in the app — the
change most likely to break selling — and would still miss the next one added.
The single chokepoint they all pass through is the table, so detection is a row
trigger on `public.inventory`. **No existing stock code path was modified.**

### The pieces

```
inventory row changes
        │
        ▼
stock_alert_trigger ──────► stock_alert_states   (dedupe state, 1 per inventory row)
 (AFTER INSERT OR UPDATE)   stock_alert_events   (outbox, 1 per real transition)
        │
        │  cron */15
        ▼
/api/cron/stock-alerts ──► claim_stock_alert_events()   FOR UPDATE SKIP LOCKED
        │                  group by org → branch → level
        │                  resolve recipients
        ▼
   Resend  ──────────────► stock_notifications  (delivery log)
                           complete_stock_alert_events()
```

The trigger **never sends email**. Postgres can't, and reaching out over the
network inside a checkout transaction would tie a customer's sale to Resend
being up. It only records state and enqueues. Classic transactional outbox.

The trigger body is wrapped in `EXCEPTION WHEN OTHERS` and only raises a
warning. **A failure in alerting must never roll back the stock write that
carried it.**

### Duplicate suppression

`stock_alert_states.notified_level` holds the highest severity already emailed
for that inventory row, `NULL` when healthy.

| Transition | Email? | New `notified_level` |
| --- | --- | --- |
| in stock → low | yes | low |
| in stock → out | yes | out |
| low → out | yes (escalation) | out |
| low → low | no | low |
| out → out | no | out |
| out → low (partial restock) | no | low |
| any → in stock (past buffer) | no | `NULL` |

Four independent guards:

1. **`notified_level`** — the state machine above.
2. **Flap damping** — recovery only clears `notified_level` once quantity
   reaches `reorder_point * 1.1`. A product oscillating on its threshold
   (10 → 9 → 10 → 9) would otherwise alert on every dip.
3. **Partial unique index** — `stock_alert_events_one_open_per_row` allows at
   most one un-processed event per `(inventory_id, level)`, so a burst of
   writes inside one transaction can only leave one queued alert.
4. **Superseding** — an escalation to out-of-stock cancels a still-queued
   low-stock event for the same row, and a restock before the drain cancels
   the queued alert entirely. An email saying "you have run out" that lands
   after somebody refilled the shelf is worse than no email.

`notified_level` is set when an event is **enqueued**, not when the email
lands. Otherwise fifty stock writes during a delivery would queue fifty alerts
while delivery was still in flight.

### Delivery and failure handling

- Events are claimed with `FOR UPDATE SKIP LOCKED`, so overlapping runs take
  different rows rather than double-sending.
- A run that dies mid-flight leaves rows in `processing`; the next run returns
  them to the queue after 15 minutes, keyed on `claimed_at` (**not**
  `created_at` — a backlogged event can be hours old and claimed a second ago).
- Up to **5 attempts**, then the event goes terminal `failed` and stays visible
  in the history.
- Events not drained within **3 days** go `stale` rather than delivering a
  figure nobody can act on.
- One send per address rather than one send with everyone in `to`: the list can
  legitimately include a supplier, and a supplier has no business seeing the
  other addresses. It also stops one bad address taking the batch down.

### Units

Quantities in `stock_alert_events` are in **base units**, like everywhere else
in the schema since `00080`. The email renders them through `formatStockFull()`
so a pharmacy that counts in boxes reads "4 Boxes 1 Packet (17 Packets)", not a
raw packet count it has to divide in its head.

### Installing

1. Apply `supabase/migrations/00083_stock_alerts.sql`.
2. Ensure `CRON_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` are set.
3. `vercel.json` registers `/api/cron/stock-alerts` at `*/15 * * * *`.
   **Sub-daily cron schedules require a Vercel Pro plan**; on Hobby, change it
   to a daily expression. Nothing about correctness depends on the interval —
   events accumulate safely and a longer interval only makes alerts less prompt.

The migration **backfills `stock_alert_states` from current inventory with
`notified_level = NULL`**, so installing it emails nobody. A product that has
been low for months stays silent until its stock next moves, at which point it
is a current event worth hearing about.

### Manual run

```bash
curl "$APP_URL/api/cron/stock-alerts?secret=$CRON_SECRET"
```

Returns counts: `remindersQueued`, `claimed`, `emailsSent`, `emailsFailed`,
`eventsSent`, `eventsSkipped`, `eventsRetried`.

### Diagnosing "we stopped getting alerts"

```sql
-- Anything stuck or failing?
select status, count(*) from stock_alert_events group by 1;

-- What did we last try to send, and did it land?
select created_at, level, recipients, status, error
from stock_notifications order by created_at desc limit 20;

-- Which rows are currently armed (outstanding, already announced)?
select * from stock_alert_states where notified_level is not null;
```

A large `skipped` count with `last_error = 'No recipient configured…'` means
the org has no recipients, no notification email, and no owner email on file.
