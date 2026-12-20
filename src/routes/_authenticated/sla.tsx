import { Link, createFileRoute } from "@tanstack/react-router";
import { AlarmClock, AlertCircle, BadgeCheck, Gauge } from "lucide-react";

import { PriorityBadge } from "@/components/Badges";
import { PageHeader, Panel } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { EmptyState, QueryBoundary } from "@/components/States";
import { Progress } from "@/components/ui/progress";
import { useTickets } from "@/hooks/useData";
import {
  PRIORITY_LABELS,
  formatDateTime,
  isFinished,
  isOverdue,
  resolvedWithinSla,
  timeUntil,
} from "@/lib/format";
import { pageHead } from "@/lib/head";
import { PRIORITIES } from "@/types";
import type { Ticket } from "@/types";

export const Route = createFileRoute("/_authenticated/sla")({
  head: () => pageHead("SLA Monitoring", "Upcoming deadlines, overdue tickets and SLA compliance."),
  component: SlaPage,
});

/** Share of finished tickets that were resolved before their deadline. */
function compliance(tickets: Ticket[]) {
  const finished = tickets.filter((t) => t.resolvedAt);
  if (finished.length === 0) return 100;
  return Math.round((finished.filter(resolvedWithinSla).length / finished.length) * 100);
}

function SlaPage() {
  const tickets = useTickets();

  return (
    <>
      <PageHeader title="SLA Monitoring" subtitle="Keep every ticket inside its response deadline." />

      <QueryBoundary query={tickets}>
        {(all) => {
          const byDeadline = (a: Ticket, b: Ticket) => a.slaDueAt.localeCompare(b.slaDueAt);
          const overdue = all.filter((t) => isOverdue(t)).sort(byDeadline);
          const upcoming = all.filter((t) => !isFinished(t) && !isOverdue(t)).sort(byDeadline);
          const withinSla = all.filter(resolvedWithinSla);

          return (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="SLA Compliance"
                  value={`${compliance(all)}%`}
                  icon={Gauge}
                  hint="Of resolved tickets"
                />
                <StatCard
                  label="Overdue Tickets"
                  value={overdue.length}
                  icon={AlertCircle}
                  tone="critical"
                />
                <StatCard
                  label="Upcoming Deadlines"
                  value={upcoming.length}
                  icon={AlarmClock}
                  tone="warning"
                />
                <StatCard
                  label="Resolved within SLA"
                  value={withinSla.length}
                  icon={BadgeCheck}
                  tone="success"
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Panel title="Overdue Tickets">
                  <DeadlineList tickets={overdue} empty="Nothing is overdue. Great work." />
                </Panel>
                <Panel title="Upcoming Deadlines">
                  <DeadlineList tickets={upcoming} empty="No open tickets with a deadline." />
                </Panel>
              </div>

              <Panel title="SLA Compliance by Priority">
                <ul className="grid gap-5 sm:grid-cols-2">
                  {PRIORITIES.map((priority) => {
                    const group = all.filter((t) => t.priority === priority);
                    const percent = compliance(group);
                    return (
                      <li key={priority}>
                        <div className="mb-2 flex items-center justify-between text-sm">
                          <span className="font-semibold">{PRIORITY_LABELS[priority]}</span>
                          <span className="text-muted-foreground">
                            {percent}% · {group.filter((t) => t.resolvedAt).length} resolved
                          </span>
                        </div>
                        <Progress value={percent} aria-label={`${PRIORITY_LABELS[priority]} compliance`} />
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            </div>
          );
        }}
      </QueryBoundary>
    </>
  );
}

function DeadlineList({ tickets, empty }: { tickets: Ticket[]; empty: string }) {
  if (tickets.length === 0) return <EmptyState title={empty} />;

  return (
    <ul className="divide-y">
      {tickets.map((ticket) => (
        <li key={ticket._id}>
          <Link
            to="/tickets/$ticketId"
            params={{ ticketId: ticket._id }}
            className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-3 hover:bg-accent"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{ticket.subject}</p>
              <p className="truncate text-xs text-muted-foreground">
                #{ticket.ticketNumber} · {ticket.customerName} · due {formatDateTime(ticket.slaDueAt)}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <PriorityBadge priority={ticket.priority} />
              <span
                className={
                  isOverdue(ticket)
                    ? "text-xs font-semibold text-critical"
                    : "text-xs text-muted-foreground"
                }
              >
                {timeUntil(ticket.slaDueAt)}
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
