<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Frontend only: no database, server functions, API routes, Lovable Cloud, Supabase or Firebase. Why: the user builds the Express + MongoDB backend separately.
- No AI features, chatbots or AI APIs, and no payment integrations. Why: explicit user restriction for this assessment project.
- All data access goes through `src/services/api.ts`; pages never call axios or import demo data directly. Why: one switch between demo mode and the real backend.
- Demo data stays in `src/data/demoData.ts` and is visibly labelled in the UI. Why: it must never be mistaken for backend data.
- Pages load data with `useQuery` hooks from `src/hooks/useData.ts`, not route loaders. Why: the API needs the browser-stored JWT and a localhost backend, so it cannot run during server rendering.
- Keep code simple: small reusable components in `src/components`, one page per route file, no new dependencies unless needed.
