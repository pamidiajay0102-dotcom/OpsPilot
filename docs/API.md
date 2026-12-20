# Ticketing API contract (Phases 1-5)

Base path `/api`. JSON in, JSON out. Every route except `/health` and `/auth/login` needs
`Authorization: Bearer <token>` from `POST /auth/login`.

> This contract was designed in Phase 3 because the original specification was not available.
> If your spec differs, this file is the checklist of what to adjust.

## Conventions

| | |
|---|---|
| Success | `{ "status": "success", "data": ... }` (lists add `"pagination"`) |
| Error | `{ "status": "error", "message": "...", "details": [...]? }` |
| Validation error | 400, `details: [{ "field": "title", "message": "..." }]` |
| Ids | 24-character hex strings. A malformed id is **400**, an unknown one **404** |
| Dates | ISO 8601 strings, UTC |
| Pagination | `?page=1&limit=20` (limit max 100). Response: `{ page, limit, total, totalPages, hasNext, hasPrev }` |

Status codes: 200 OK, 201 created, 204 deleted, 400 bad input, 401 not logged in / bad token,
403 logged in but not allowed, 404 not found, 409 conflict (closed ticket), 500 server error.

## Roles

| Action | admin | agent |
|---|:-:|:-:|
| List, view, create, edit tickets | yes | yes |
| Read and add messages, read history | yes | yes |
| Assign / unassign any ticket to anyone | yes | no |
| Assign a ticket **to themselves**, or release one **they hold** | yes | yes |
| Delete a ticket | yes | **no (403)** |
| See SLA policy, SLA summary, overdue tickets | yes | yes |
| List, view, create, edit customers | yes | yes |
| Delete a customer | yes | **no (403)** |
| List and view agents (with workload) | yes | yes |
| Create, edit, deactivate agents, reset their password | yes | **no (403)** |
| Dashboard, ticket analytics, SLA report and SLA breaches | yes | yes |
| Per-agent performance report | yes | **no (403)** |
| List, view, create and use response templates | yes | yes |
| Edit or delete a response template | yes (any) | only their own |

## Ticket object

```json
{
  "id": "665f...", "ticketNumber": 7, "reference": "TKT-7",
  "title": "VPN keeps disconnecting", "description": "...",
  "status": "open", "priority": "medium",
  "requester": { "name": "Riley Remote", "email": "riley@remote.com" },
  "assignee":  { "id": "...", "name": "Alex Agent", "email": "...", "role": "agent" },
  "createdBy": { "id": "...", "name": "Ada Admin",  "email": "...", "role": "admin" },
  "resolvedAt": null, "closedAt": null,
  "customer": "665e...",
  "firstResponseDueAt": "...", "resolutionDueAt": "...", "firstRespondedAt": null,
  "sla": { "firstResponse": { "state": "pending" }, "resolution": { "state": "on_track", "minutesRemaining": 4210 },
           "isOverdue": false, "isAtRisk": false, "firstResponseDueAt": "...", "resolutionDueAt": "...", "firstRespondedAt": null },
  "createdAt": "...", "updatedAt": "..."
}
```
`customer` is the linked customer's id, or `null`. `sla` is computed on every read (see *SLA* below).
`assignee` is `null` when unassigned. `status`: `open | in_progress | resolved | closed`.
`priority`: `low | medium | high | urgent`. `ticketNumber` is sequential and never reused.
`resolvedAt` / `closedAt` are maintained automatically from `status`.

## Endpoints

### `POST /tickets`
Body: `title` (3-200), `description` (1-5000) required, plus **either** `requester: { name, email }`
**or** `customerId` (a managed customer: their name and email are copied into `requester`, and any
`requester` sent alongside is ignored); `priority`, `status` optional.
Anything else (`ticketNumber`, `assignee`, `createdBy`, deadlines) is ignored.
Unknown customer 404, deactivated customer 400. Returns **201** with the ticket, SLA deadlines
already set from the priority. Writes a `ticket_created` history entry.

### `GET /tickets`
| Query | Meaning |
|---|---|
| `search` | Case-insensitive text match on title, description, requester name and email. `42`, `TKT-42` also match ticket number 42. Max 100 chars |
| `status` | One or several, comma-separated: `open,in_progress` |
| `priority` | One or several, comma-separated |
| `assignee` | `me`, `unassigned`, or a user id |
| `createdFrom`, `createdTo` | ISO dates, inclusive |
| `sla` | `overdue` (late on either deadline), `response_overdue`, `resolution_overdue`, or `at_risk` (a deadline within the next hour). Open tickets only |
| `sort` | `createdAt` (default `-createdAt`), `updatedAt`, `ticketNumber`, `title`. Prefix `-` for descending |
| `page`, `limit` | Pagination |

Filters combine with AND. Invalid values are a 400, never silently ignored.

### `GET /tickets/:id`
Returns the ticket.

### `PATCH /tickets/:id`
Any of `title`, `description`, `status`, `priority`, `requester` (`name` and/or `email`).
At least one is required. Changing nothing returns 200 and writes no history.
History written: `status_changed` and `priority_changed` (each with `{ from, to }`), and one
`ticket_updated` (`{ fields: [...] }`) for title / description / requester.

### `PUT /tickets/:id/assignee`
Body `{ "assigneeId": "<user id>" }` to assign, or `{ "assigneeId": null }` to unassign.
Assignee must exist (404) and be active (400). Agents are limited as shown in *Roles* (403).
Re-assigning to the current assignee is a no-op. History: `assigned` (`{ from, to, toName }`)
or `unassigned` (`{ from, fromName }`).

### `DELETE /tickets/:id`  (admin only)
**204**. Also deletes the ticket's messages and history.

### `POST /tickets/:id/messages`
Body: `body` (1-5000), optional `isInternal` (boolean, default false = public reply,
true = internal staff note). Returns **201** with the message and its `author`.
Closed tickets reject new messages with **409**; resolved tickets still accept them.
The first **public** reply sets `firstRespondedAt` (internal notes do not).
History: `message_added` (`{ messageId, isInternal }`).

### `GET /tickets/:id/messages`
Paginated, **oldest first**. Each item: `{ id, ticket, author, body, isInternal, createdAt, updatedAt }`.

### `GET /tickets/:id/activity`
Paginated, **newest first**. Each item: `{ id, ticket, actor, type, details, createdAt }`.
Types: `ticket_created`, `ticket_updated`, `status_changed`, `priority_changed`,
`assigned`, `unassigned`, `message_added`.

## SLA (service level agreement)

Every ticket has two deadlines, in calendar hours from the moment it was **created**:

| Priority | First public reply within | Resolved within |
|---|---|---|
| urgent | 1 hour | 4 hours |
| high | 4 hours | 24 hours |
| medium (default) | 8 hours | 72 hours |
| low | 24 hours | 168 hours (7 days) |

- The numbers live in one place: `SLA_POLICY` in `src/services/slaService.js`.
- Changing a ticket's priority recalculates both deadlines, still from the creation time, so raising the
  priority of an old ticket can make it overdue immediately.
- The clock stops when the ticket is resolved or closed. Reopening it restarts the check against the same deadlines.
- A ticket is **overdue** when it is open or in progress and either: nobody has sent a public reply and the
  first-reply deadline has passed, or the resolution deadline has passed. Being exactly on the deadline is not late.
- **At risk** means not overdue yet, with a deadline inside the next 60 minutes.
- Tickets that existed before SLA tracking have no deadlines and are never reported overdue. Run
  `npm run backfill:sla` once to give them deadlines (old open tickets will usually come out overdue).

The `sla` object on every ticket: `firstResponse.state` is `pending | overdue | met | breached | not_applicable | unknown`;
`resolution.state` is `on_track | at_risk | overdue | met | breached | unknown`; plus `isOverdue`, `isAtRisk`,
and `resolution.minutesRemaining` for open tickets.

### `GET /sla/policy`
The table above as JSON: `{ clock, atRiskWindowMinutes, priorities: { urgent: { firstResponseHours, resolutionHours }, ... } }`.

### `GET /sla/summary`
Counts of open tickets, computed by the database in one aggregation:
`{ generatedAt, totals: { open, responseOverdue, resolutionOverdue, overdue, atRisk }, byPriority: { urgent: { open, responseOverdue, resolutionOverdue, overdue }, high, medium, low } }`.
Every priority is always present. `overdue` counts a ticket once even if it is late on both deadlines.

## Customers

A customer is a person or company that raises tickets. They cannot log in.

```json
{ "id": "...", "name": "Priya Sharma", "email": "priya@acme.com", "phone": "", "company": "Acme", "notes": "", "isActive": true, "createdAt": "...", "updatedAt": "..." }
```

| Endpoint | Notes |
|---|---|
| `POST /customers` | `name`, `email` required (email unique, stored lowercase: duplicate is **409**); `phone`, `company`, `notes` optional. **201** |
| `GET /customers` | `search` (name, email, company), `isActive=true\|false`, `sort` (`name` default, `email`, `company`, `createdAt`, `-` for descending), `page`, `limit` |
| `GET /customers/:id` | The customer plus `tickets: { total, byStatus: { open, in_progress, resolved, closed }, overdue }` |
| `PATCH /customers/:id` | Any of `name`, `email`, `phone`, `company`, `notes`, `isActive`. Old tickets keep their original requester details |
| `DELETE /customers/:id` | **Admin only.** **409** if the customer has any tickets (deactivate instead). **204** otherwise |
| `GET /customers/:id/tickets` | Same filters, `sla`, sorting and paging as `GET /tickets`, limited to this customer |

## Support agents

Agents are the users with role `agent`. These endpoints never show or change admins.

```json
{ "id": "...", "name": "Alex Agent", "email": "agent@example.com", "role": "agent", "isActive": true,
  "createdAt": "...", "workload": { "open": 3, "overdue": 1 } }
```
`workload` counts the open (open + in progress) tickets assigned to the agent, and how many of those are overdue.

| Endpoint | Notes |
|---|---|
| `GET /agents` | Any role. `search` (name, email), `isActive`, `page`, `limit`. Sorted by name |
| `GET /agents/:id` | Any role |
| `POST /agents` | **Admin only.** `name`, `email`, `password` (8-72 characters). The role is always `agent`. Duplicate email **409**. **201** |
| `PATCH /agents/:id` | **Admin only.** Any of `name`, `email`, `password` (reset), `isActive`. The role cannot be changed |

**Deactivating** an agent (`isActive: false`) takes effect immediately: their login stops working, they cannot
be assigned tickets, and every **open or in-progress** ticket they hold is unassigned, each with an `unassigned`
history entry (`details.reason = "agent_deactivated"`). The response includes `meta.releasedTickets`.
Resolved and closed tickets keep their assignee as a record. Agents are never deleted, only deactivated.

## Dashboard, analytics and reports

All of these are read-only, and every number in them is computed by the database from the ticket, user and
customer records at the moment of the request. Nothing is cached, precomputed or fixed in the code.

**Time window.** `?days=N` (whole number 1-365, default 30) means the last N **UTC calendar days including today**.
`?days=7` starts at 00:00 UTC six days ago, so a daily chart always has exactly N points and the first day is
never partial. Anything else for `days` is a **400**. `range.from` is the start of the window, as an ISO date.

**Always complete.** Every status and every priority is always present (with zeros). Averages and rates are
`null` when there is nothing to average, never `0`. Averages are in hours, rounded to 2 decimals; rates are
percentages rounded to 1 decimal.

### `GET /dashboard/stats`  (admin, agent)
```json
{
  "generatedAt": "2026-12-19T10:00:00.000Z",
  "range": { "days": 30, "from": "2026-11-20T00:00:00.000Z" },
  "tickets": {
    "total": 11,
    "byStatus": { "open": 6, "in_progress": 1, "resolved": 3, "closed": 1 },
    "unassignedOpen": 3,
    "createdInRange": 9,
    "resolvedInRange": 4
  },
  "sla": { "overdue": 3, "responseOverdue": 2, "resolutionOverdue": 1, "atRisk": 1 },
  "averages": { "firstResponseHours": 1, "resolutionHours": 104.5 },
  "people": { "activeAgents": 2, "activeCustomers": 3 },
  "mine": { "open": 3, "overdue": 2, "resolvedInRange": 2 }
}
```
- `tickets.total`, `byStatus`, `unassignedOpen`, `sla.*` are right now and ignore the window.
- `createdInRange` / `resolvedInRange` count tickets created / resolved inside the window.
- `averages.firstResponseHours`: tickets created in the window that have had a public reply, creation to first reply.
  `averages.resolutionHours`: tickets resolved in the window, creation to resolution.
- `sla.overdue` counts a ticket once even if it is late on both deadlines. `atRisk` = a deadline in the next hour.
- `mine` is about the logged-in user: open tickets assigned to them (open + in progress), how many are overdue, and
  how many they resolved in the window.

### `GET /analytics/tickets`  (admin, agent)
```json
{
  "generatedAt": "...", "range": { "days": 7, "from": "...", "to": "..." },
  "totals": { "created": 9, "resolved": 4 },
  "byStatus": { "open": 5, "in_progress": 1, "resolved": 2, "closed": 1 },
  "byPriority": {
    "urgent": { "total": 3, "open": 2, "resolved": 1, "avgFirstResponseHours": 0.5, "avgResolutionHours": 3 },
    "high": { "...": "same keys" }, "medium": { "...": "..." }, "low": { "...": "..." }
  },
  "volume": [ { "date": "2026-12-13", "created": 1, "resolved": 0 }, "... one entry per day, oldest first, today last ..." ],
  "topRequesters": [ { "email": "priya@acme.com", "name": "Priya Sharma", "customerId": "665e...", "tickets": 4 } ]
}
```
- `byStatus` and `byPriority` cover tickets **created** in the window (`open` = open + in progress; `resolved` =
  resolved + closed).
- `totals.resolved` and `volume[].resolved` count tickets by the day they were **resolved**, whenever they were created.
- `topRequesters`: up to 5, busiest first (ties by email), grouped by requester email; `customerId` is `null`
  for requesters who are not managed customers.

### `GET /reports/sla`  (admin, agent)
```json
{
  "generatedAt": "...", "range": { "days": 30, "from": "..." },
  "overall": {
    "total": 9, "tracked": 9,
    "firstResponse": { "met": 5, "breached": 2, "pending": 2, "complianceRate": 71.4 },
    "resolution":    { "met": 2, "breached": 2, "pending": 5, "complianceRate": 50 }
  },
  "byPriority": { "urgent": { "total": 3, "tracked": 3, "firstResponse": { "...": "..." }, "resolution": { "...": "..." } }, "high": {}, "medium": {}, "low": {} }
}
```
For tickets **created** in the window. `tracked` = tickets that have deadlines (older ones are skipped until backfilled).
- **met**: the deadline was kept. **breached**: answered or resolved late, or still open past the deadline.
  **pending**: still open and the deadline has not passed.
- `complianceRate = met / (met + breached) * 100`; `null` when both are 0. `overall` is the sum of the four priorities.

### `GET /reports/sla/breaches`  (admin, agent)
Same `?days=`, plus `page` and `limit`. A paginated list of tickets (the standard ticket object, newest first) created in
the window that broke an SLA: answered late, resolved late, or overdue right now.

### `GET /reports/agents`  (admin only)
```json
{
  "generatedAt": "...", "range": { "days": 30, "from": "..." },
  "unassigned": { "open": 3, "overdue": 1 },
  "agents": [ {
    "id": "...", "name": "Alex Agent", "email": "alex@example.com", "isActive": true,
    "open": 3, "inProgress": 0, "overdue": 2,
    "resolved": 2, "resolvedOnTime": 1, "resolvedLate": 1, "slaComplianceRate": 50, "avgResolutionHours": 49
  } ]
}
```
Sorted by name. `open` is open + in progress (as in `GET /agents` workload) and `inProgress` is the part of it in
progress. `resolved*` and `avgResolutionHours` cover tickets the agent resolved in the window.
`slaComplianceRate = resolvedOnTime / (resolvedOnTime + resolvedLate)`. A deactivated agent is listed only while
they still have open tickets or recent resolutions.

## Response templates

Reusable replies. Anyone on the team can read, create and use any template; only its author or an admin can change or delete it.

```json
{ "id": "...", "name": "Refund approved", "body": "Hi {{customer_name}}, ...", "category": "billing", "isActive": true,
  "createdBy": { "id": "...", "name": "Alex Agent", "email": "alex@example.com", "role": "agent" },
  "createdAt": "...", "updatedAt": "..." }
```

| Endpoint | Notes |
|---|---|
| `POST /templates` | `name` (1-100) and `body` (1-5000) required; `category` (max 50), `isActive` optional. Names are unique ignoring case (**409**). **201** |
| `GET /templates` | `search` (name, body, category), `category` (exact), `isActive=true\|false`, `page`, `limit`. A-Z by name |
| `GET /templates/:id` | |
| `PATCH /templates/:id` | Any of `name`, `body`, `category`, `isActive`. **403** unless author or admin |
| `DELETE /templates/:id` | **204**. **403** unless author or admin |
| `POST /templates/:id/render` | Body `{ "ticketId": "..." }`. Returns `{ templateId, ticketId, body, unknownPlaceholders }`. Inactive template **409** |

**Placeholders** (`{{name}}`, spaces and letter case ignored): `customer_name`, `customer_email`, `ticket_number`
(e.g. `TKT-42`), `ticket_title`, `ticket_priority`, `ticket_status`, `agent_name` (the logged-in user who rendered it).
Unknown placeholders are left exactly as written and listed in `unknownPlaceholders`, so a typo is visible. Values are
inserted literally and never re-scanned, so a customer name containing `{{agent_name}}` cannot inject anything.
Rendering never changes the stored template.
