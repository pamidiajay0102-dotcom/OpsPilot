import { Link, useNavigate } from "@tanstack/react-router";
import { Bell, FlaskConical, Menu, Search } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useTickets } from "@/hooks/useData";
import { useAuth } from "@/lib/auth";
import { initials, isOverdue, timeUntil } from "@/lib/format";
import { isDemoMode } from "@/services/api";

export function Navbar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const tickets = useTickets();
  const overdue = (tickets.data ?? []).filter((ticket) => isOverdue(ticket));

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    navigate({ to: "/tickets", search: { q: query.trim() } });
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur-md sm:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0 lg:hidden"
        onClick={onOpenMenu}
        aria-label="Open menu"
      >
        <Menu className="size-5" />
      </Button>

      <form onSubmit={handleSearch} role="search" className="relative min-w-0 max-w-md flex-1">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search tickets..."
          aria-label="Search tickets"
          className="h-10 w-full rounded-xl border border-transparent bg-secondary pl-10 pr-3 text-sm outline-hidden placeholder:text-muted-foreground focus:border-ring focus:bg-card"
        />
      </form>

      <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
        {isDemoMode ? (
          <span
            title="The app is showing built-in demo data, not data from your backend."
            className="hidden items-center gap-1.5 rounded-full bg-warning/15 px-3 py-1 text-xs font-semibold text-warning sm:inline-flex"
          >
            <FlaskConical className="size-3.5" />
            Demo data
          </span>
        ) : null}

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
              <Bell className="size-5" />
              {overdue.length > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex size-4.5 items-center justify-center rounded-full bg-critical text-[10px] font-bold text-primary-foreground">
                  {overdue.length}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-0">
            <p className="border-b px-4 py-3 text-sm font-bold">Overdue tickets</p>
            {overdue.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                Nothing is overdue.
              </p>
            ) : (
              <ul className="max-h-72 overflow-y-auto">
                {overdue.map((ticket) => (
                  <li key={ticket._id}>
                    <Link
                      to="/tickets/$ticketId"
                      params={{ ticketId: ticket._id }}
                      className="block px-4 py-2.5 text-sm hover:bg-accent"
                    >
                      <span className="block truncate font-medium">{ticket.subject}</span>
                      <span className="text-xs text-critical">
                        {ticket.ticketNumber} · {timeUntil(ticket.slaDueAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </PopoverContent>
        </Popover>

        <div className="flex items-center gap-2.5">
          <div className="bg-gradient-primary flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-primary-foreground">
            {user ? initials(user.name) : ""}
          </div>
          <div className="hidden leading-tight md:block">
            <p className="text-sm font-semibold">{user?.name}</p>
            <p className="text-xs capitalize text-muted-foreground">{user?.role}</p>
          </div>
        </div>
      </div>
    </header>
  );
}
