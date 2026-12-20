# OpsPilot

OpsPilot is a customer-support and ticket-management application for organizing support requests, assigning work to agents, tracking service-level agreements (SLAs), and reviewing operational performance. It is built as a MERN-style full-stack application with a React/TypeScript frontend and a Node.js/Express/MongoDB backend.

> **Project note:** OpsPilot is a conventional application. It does not include AI features or AI integrations. Code0 was used as a development tool only; it is not part of the shipped product.

## Features

- Dashboard with operational statistics and charts.
- Create, view, update, search, filter, and manage support tickets.
- Ticket priorities, statuses, assignments, replies, internal notes, and activity history.
- Customer and support-agent management.
- SLA deadlines, status tracking, and SLA reporting.
- Reusable response templates.
- Reports and analytics views.
- Authentication with JWT; passwords are hashed with bcrypt.
- Demo mode in the frontend for trying the UI without a running backend.

## Technology stack

### Frontend
- React 19, TypeScript, Vite
- TanStack Router and TanStack Query
- Tailwind CSS and Radix UI
- Recharts
- Axios, React Hook Form, and Zod
- Vitest and Testing Library

### Backend
- Node.js and Express 5
- MongoDB and Mongoose
- JSON Web Tokens (JWT) and bcryptjs
- Helmet, CORS, Morgan, and dotenv
- Jest and Supertest

## Architecture

The application is split into two Git branches:

- `main`: frontend application.
- `backend`: Express API and MongoDB data layer.

The frontend talks to the backend over HTTP using the API base URL configured by `VITE_API_URL`. In real-backend mode it sends the JWT as a Bearer token. The backend exposes REST endpoints for authentication, tickets, customers, agents, SLA, templates, dashboard statistics, analytics, and reports. MongoDB persistence is handled through Mongoose models.

In the frontend, `src/services/api.ts` selects between the real HTTP API and a demo-data API. Demo mode is enabled unless `VITE_USE_DEMO_DATA=false` is explicitly set.

## Repository layout

```text
OpsPilot/
├── frontend (main branch)
│   ├── src/
│   │   ├── components/
│   │   ├── data/
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── routes/
│   │   └── services/
│   └── package.json
└── backend (backend branch)
    ├── src/
    │   ├── config/
    │   ├── controllers/
    │   ├── middleware/
    │   ├── models/
    │   ├── routes/
    │   └── services/
    ├── scripts/
    ├── tests/
    └── package.json
```

## Prerequisites

- Node.js (use a current LTS release).
- npm (or Bun for the frontend).
- A MongoDB database, such as MongoDB Atlas, for backend mode.

## Setup and installation

Clone the frontend branch:

```bash
git clone --branch main https://github.com/pamidiajay0102-dotcom/OpsPilot.git
cd OpsPilot
npm install
```

In a second terminal, clone the backend branch into a sibling directory:

```bash
git clone --branch backend https://github.com/pamidiajay0102-dotcom/OpsPilot.git OpsPilot-backend
cd OpsPilot-backend
npm install
```

### Configure the backend

Create a `.env` file in `OpsPilot-backend/`:

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=replace_with_a_random_secret_at_least_32_characters_long
JWT_EXPIRES_IN=1d
CORS_ORIGIN=http://localhost:8080
```

Keep secrets out of Git. The backend requires `MONGODB_URI` and a `JWT_SECRET` of at least 32 characters. `CORS_ORIGIN` should match the frontend origin used in your browser.

### Configure the frontend

For demo mode, no backend configuration is required. To use the real API, create `.env.local` in the frontend root:

```env
VITE_API_URL=http://localhost:5000/api
VITE_USE_DEMO_DATA=false
```

The frontend repository includes `.env.example`; use it as a starting point and replace the API URL when running locally.

## Run the application

Start MongoDB (or make sure your Atlas cluster is reachable), then start the backend:

```bash
cd OpsPilot-backend
npm run dev
```

Start the frontend in another terminal:

```bash
cd OpsPilot
npm run dev
```

Open the local URL printed by Vite (the configured project currently uses port `8080`). If you have not configured the real API, the frontend uses built-in demo data; demo changes are held in browser memory and are reset on reload.

### Optional backend demo seed

The backend provides seed scripts. Run the base seed first to create the demo admin/agent accounts, then seed sample customers and tickets:

```bash
cd OpsPilot-backend
npm run seed
npm run seed:demo
```

Do not run demo seeding against a production database.

## Tests

Frontend:

```bash
npm test
npm run lint
npm run build
```

Backend:

```bash
npm test
```

## Screenshots and demonstration

Screenshots and a recorded walkthrough have not yet been added to this repository. Add genuine application captures under `docs/screenshots/` and embed them here, for example:

```md
![OpsPilot dashboard](docs/screenshots/dashboard.png)
![Ticket management](docs/screenshots/tickets.png)
```

**Live API base URL currently configured in the frontend example:** https://opspilot-1-nxos.onrender.com/api

A frontend live-demo URL and a short screen-recording link should be added here once confirmed. The API URL above is an API endpoint, not a clickable frontend demonstration.

## AI development experience: Code0

Code0 was used as a development aid during the implementation process. Its role was limited to helping with development work; it is not embedded in OpsPilot, and the application does not send user data to an AI service or depend on an AI API at runtime.

**The exact 3–5 Code0 tasks, prompts, and outcomes still need to be filled in from the developer's actual Code0 history.** They are intentionally not invented in this README. For each task, document:
1. The concrete task and relevant file/feature.
2. What you asked Code0 to do.
3. What suggestions or code it produced.
4. How you reviewed, tested, and verified the result yourself.
5. The outcome (including any changes you made to its suggestion).

| # | Actual development task completed with Code0 | How the result was independently checked | Outcome |
|---|---|---|---|
| 1 | Add the first verified Code0 task here. | Add the actual test/review performed. | Add the actual result. |
| 2 | Add the second verified Code0 task here. | Add the actual test/review performed. | Add the actual result. |
| 3 | Add the third verified Code0 task here. | Add the actual test/review performed. | Add the actual result. |
| 4 (optional) | Add another verified task here. | Add the actual test/review performed. | Add the actual result. |
| 5 (optional) | Add another verified task here. | Add the actual test/review performed. | Add the actual result. |

## Security notes

- Never commit `.env`, `.env.local`, database credentials, JWT secrets, or real customer data.
- Use a strong, private JWT secret in each environment.
- Restrict CORS to the deployed frontend origin in production.
- Demo seed scripts are intended for development/demo databases only.

## License

No open-source license has been added yet. Unless a license is added, standard copyright applies and reuse is not automatically granted.
