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

## Screenshots and demo video

The following resources provide a visual walkthrough of OpsPilot and supporting project evidence.

### Demo video

[Watch the OpsPilot application demo](https://drive.google.com/file/d/1HDrczay5XlNgSFeq8Z__BJeZ7lrrBRqG/view?usp=sharing)

The recorded walkthrough demonstrates the main application experience, including signing in, viewing the dashboard, managing support tickets, creating a ticket, reviewing ticket details, monitoring SLAs, and viewing reports. Use the video to see how the main workflows fit together.

### Application screenshots

[View the OpsPilot screenshots on Google Drive](https://drive.google.com/drive/folders/1lQZMos3gVvhFH6vpHUZbJvt-tuBMHZ_V?usp=drive_link)

This folder contains screenshots of the application interface. The images provide a quick visual reference for the dashboard and other OpsPilot screens without needing to run the application locally.

### Code0 development evidence

[View the Code0 development screenshots and records](https://drive.google.com/drive/folders/1EjZ4wWzVytDDrdML6YeMmDbwcGy2QM63?usp=sharing)

These materials document the Code0-assisted development workflow. Code0 was used as a development aid to support project work; it is not included as a feature, service, or runtime integration in OpsPilot. The application itself does not include AI features or AI integrations.
Code0 was used as a development assistance tool throughout the development of OpsPilot. It helped me understand the existing project structure, explore the frontend and backend architecture, identify important files, and review the application's implementation.

How I Used Code0
Project Structure Analysis: Used Code0 to explore the repository and understand the organization of frontend and backend folders.
Codebase Exploration: Asked Code0 to identify important application entry points, MongoDB models, API routes, and project files.
Development Guidance: Used Code0 to understand how different parts of the application are organized and how they work together.
Code Understanding: Used its explanations to become more familiar with the existing codebase before making changes.
Development Workflow: Used Code0 as a supporting tool during development and project investigation.

**Live API base URL currently configured in the frontend example:** https://opspilot-1-nxos.onrender.com/api

The API URL above is an API endpoint, not a clickable frontend demonstration.

## AI development experience: Code0

Code0 was used as a development aid during the implementation process. Its role was limited to helping with development work; it is not embedded in OpsPilot, and the application does not send user data to an AI service or depend on an AI API at runtime.

The following entry is based on the Code0 chat screenshots shared for this repository. Additional tasks should be added only when supported by the actual Code0 history.

| # | Development task asked of Code0 | What the available history shows | Outcome / verification |
|---|---|---|---|
| 1 | **Project structure exploration:** inspect the project and identify the frontend folder, backend folder, MongoDB models, API routes, and main application entry points. The prompt also explicitly said not to modify files and requested a simple project explanation. | Code0's visible activity shows it checking the working tree, listing repositories and files, and attempting workspace/path searches. Some search and directory commands were blocked or returned errors in the captured session. | The screenshots document the investigation request and attempted exploration, but do not show a completed project-structure explanation. No code modification is claimed for this task. |

To document further Code0 work, add the actual prompt, the response or code it produced, and how you reviewed or tested the result. Do not claim a change was implemented or verified unless it was actually completed.

## Security notes

- Never commit `.env`, `.env.local`, database credentials, JWT secrets, or real customer data.
- Use a strong, private JWT secret in each environment.
- Restrict CORS to the deployed frontend origin in production.
- Demo seed scripts are intended for development/demo databases only.

## License

No open-source license has been added yet. Unless a license is added, standard copyright applies and reuse is not automatically granted.
