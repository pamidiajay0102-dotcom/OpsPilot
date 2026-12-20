import { createFileRoute, redirect } from "@tanstack/react-router";

import { pageHead } from "@/lib/head";

// The home address opens the dashboard (which sends signed-out users to /login).
export const Route = createFileRoute("/")({
  head: () => pageHead("Support Hub", "OpsPilot customer support and ticket management system."),
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
