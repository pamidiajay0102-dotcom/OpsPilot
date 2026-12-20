import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FolderOpen,
  Hourglass,
  Plus,
  Ticket,
} from "lucide-react";

import { PriorityChart, TrendChart } from "@/components/Charts";
import { PageHeader, Panel } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { EmptyState, QueryBoundary } from "@/components/States";
import { TicketTable } from "@/components/TicketTable";
import { Button } from "@/components/ui/button";
import { useDashboardStats } from "@/hooks/useData";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => pageHead("Dashboard", "Overview of support tickets, trends and recent activity."),
  component: DashboardPage,
});

function DashboardPage() {
  const { user } = useAuth();
  const stats = useDashboardStats();
  const firstName = user?.name.split(" ")[0] ?? "";

  return (
    <>
      <PageHeader
        title={`Welcome back, ${firstName}!`}
        subtitle="Here's what's happening with your support today."
        action={
          <Button asChild variant="premium">
            <Link to="/tickets/new">
              <Plus className="size-4" />
              Create Ticket
            </Link>
          </Button>
        }
      />

      <QueryBoundary query={stats}>
        {(data) => (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <StatCard label="Total Tickets" value={data.totals.total} icon={Ticket} />
              <StatCard label="Open Tickets" value={data.totals.open} icon={FolderOpen} tone="info" />
              <StatCard label="In Progress" value={data.totals.inProgress} icon={Clock} />
              <StatCard
                label="Waiting for Customer"
                value={data.totals.waitingCustomer}
                icon={Hourglass}
                tone="warning"
              />
              <StatCard
                label="Resolved"
                value={data.totals.resolved}
                icon={CheckCircle2}
                tone="success"
              />
              <StatCard
                label="Overdue"
                value={data.totals.overdue}
                icon={AlertCircle}
                tone="critical"
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-5">
              <Panel title="Ticket Trends" className="lg:col-span-3">
                <TrendChart data={data.trend} />
              </Panel>
              <Panel title="Priority Distribution" className="lg:col-span-2">
                <PriorityChart data={data.priority} />
              </Panel>
            </div>

            <div className="grid gap-6 2xl:grid-cols-3">
              <Panel
                title="Recent Tickets"
                className="2xl:col-span-2"
                action={
                  <Link to="/tickets" className="text-sm font-semibold text-primary hover:underline">
                    View all
                  </Link>
                }
              >
                <TicketTable tickets={data.recentTickets} compact />
              </Panel>

              <Panel title="Recent Activity">
                {data.recentActivity.length === 0 ? (
                  <EmptyState title="No activity yet" />
                ) : (
                  <ol className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-1">
                    {data.recentActivity.map((item) => (
                      <li key={item._id} className="flex gap-3">
                        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
                        <div className="min-w-0">
                          <p className="text-sm">
                            <span className="font-semibold">#{item.ticketNumber}</span> {item.text}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(item.createdAt)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
            </div>
          </div>
        )}
      </QueryBoundary>
    </>
  );
}
