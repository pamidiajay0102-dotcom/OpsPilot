# OpsPilot - Customer Support and Ticket Management (frontend)

Frontend only. The backend (Node.js, Express, MongoDB Atlas) is developed separately and
is expected at `http://localhost:5000/api`.

## Run it

```bash
bun install      # or: npm install
bun run dev      # or: npm run dev   -> http://localhost:8080
bun run test     # unit tests
```

## Demo data vs real backend

By default the app runs in **demo mode**: every request is answered from
`src/data/demoData.ts`, kept in browser memory (changes are lost on reload). A "Demo data"
badge is shown in the top bar and on the login page. Demo data never comes from MongoDB.

To use the real backend, create `.env.local` (see `.env.example`):

```
VITE_API_URL=http://localhost:5000/api
VITE_USE_DEMO_DATA=false
```

The backend must allow CORS from the frontend address. The JWT returned by
`POST /auth/login` (`{ token, user }`) is stored in `localStorage` and sent as
`Authorization: Bearer <token>`. A `401` response signs the user out.

## Folder structure

```
src/
  types.ts               Data shapes (Ticket, User, Template, ...) and valid priorities/statuses
  data/demoData.ts       DEMO data only
  services/
    config.ts            API address and the demo-mode switch
    httpApi.ts           REAL API: axios instance, JWT header, every endpoint
    demoApi.ts           DEMO API: same functions, answered from demo data
    api.ts               Picks one of the two; the only file the UI imports
  hooks/useData.ts       Data hooks (useTickets, useUsers, ...) used by the pages
  lib/
    auth.tsx             AuthProvider and useAuth (login, logout, current user)
    format.ts            Labels, dates, SLA helpers, error messages
    head.ts              Page titles
  components/
    Sidebar.tsx          Side menu and logo
    Navbar.tsx           Search, notifications, profile
    StatCard.tsx         Statistic card
    TicketTable.tsx      Ticket table (full and compact)
    TicketForm.tsx       Create / edit ticket form with validation
    Badges.tsx           StatusBadge, PriorityBadge
    States.tsx           LoadingState, ErrorMessage, EmptyState, QueryBoundary
    ConfirmationDialog.tsx
    Charts.tsx           Trend, priority and bar charts (Recharts)
    PageHeader.tsx       PageHeader and Panel
    FormField.tsx        Label + input + error
    ui/                  Base controls (buttons, inputs, dialogs, selects)
  routes/                One file per page (TanStack Router, file based)
    login.tsx
    _authenticated.tsx   Layout for signed-in pages (sidebar + navbar)
    _authenticated/      dashboard, tickets (list, new, details, edit), customers,
                         agents, sla, templates, reports
  styles.css             Colours, fonts and shared styles
```

## Endpoints the frontend calls

`POST /auth/login`, `GET /auth/me`, `GET|POST /tickets`, `GET|PATCH|DELETE /tickets/:id`,
`POST /tickets/:id/messages`, `GET|POST /users`, `GET /customers`, `GET /dashboard/stats`,
`GET /reports`, `GET|POST /templates`, `PATCH|DELETE /templates/:id`.

The exact response shapes are the interfaces in `src/types.ts`. Notes:

- `GET /tickets` returns the full array; search, filters and pagination run in the browser.
- `assignedTo` is the user's `_id` (not a populated object), or `null`.
- A ticket carries `messages` (`type`: `reply` or `internal_note`) and `activity`.
- `PATCH /tickets/:id` and `POST /tickets/:id/messages` return the updated ticket.
