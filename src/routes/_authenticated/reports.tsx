import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Gauge, Ticket, Timer } from "lucide-react";

import { BarsChart, PriorityChart } from "@/components/Charts";
import { PageHeader, Panel } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { QueryBoundary } from "@/components/States";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useReports } from "@/hooks/useData";
import { PRIORITY_LABELS } from "@/lib/format";
import { pageHead } from "@/lib/head";
import type { Priority } from "@/types";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => pageHead("Reports", "Ticket volume, resolution time, SLA and agent performance."),
  component: ReportsPage,
});

function ReportsPage() {
  const reports = useReports();

  return (
    <>
      <PageHeader title="Reports" subtitle="How your support team is performing." />

      <QueryBoundary query={reports}>
        {(data) => (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Tickets Created" value={data.ticketsCreated} icon={Ticket} />
              <StatCard
                label="Tickets Resolved"
                value={data.ticketsResolved}
                icon={CheckCircle2}
                tone="success"
              />
              <StatCard
                label="Avg. Resolution Time"
                value={`${data.avgResolutionHours}h`}
                icon={Timer}
                tone="info"
              />
              <StatCard
                label="SLA Compliance"
                value={`${data.slaCompliance}%`}
                icon={Gauge}
                tone="warning"
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-5">
              <Panel title="Tickets Created vs Resolved" className="lg:col-span-3">
                <BarsChart
                  data={data.monthly}
                  bars={[
                    { key: "created", name: "Created", color: "var(--chart-1)" },
                    { key: "resolved", name: "Resolved", color: "var(--chart-2)" },
                  ]}
                />
              </Panel>
              <Panel title="Priority Distribution" className="lg:col-span-2">
                <PriorityChart data={data.priority} />
              </Panel>
            </div>

            <div className="grid gap-6 lg:grid-cols-5">
              <Panel title="Resolution Time by Priority" className="lg:col-span-2">
                <BarsChart
                  data={data.resolutionTime.map((item) => ({
                    label: PRIORITY_LABELS[item.label as Priority] ?? item.label,
                    hours: item.hours,
                  }))}
                  bars={[{ key: "hours", name: "Average hours", color: "var(--chart-5)" }]}
                />
              </Panel>

              <Panel title="Agent Performance" className="lg:col-span-3">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/60 hover:bg-muted/60">
                      <TableHead>Agent</TableHead>
                      <TableHead className="text-right">Assigned</TableHead>
                      <TableHead className="text-right">Resolved</TableHead>
                      <TableHead className="text-right">Avg. Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.agentPerformance.map((agent) => (
                      <TableRow key={agent.name}>
                        <TableCell className="whitespace-nowrap font-semibold">{agent.name}</TableCell>
                        <TableCell className="text-right">{agent.assigned}</TableCell>
                        <TableCell className="text-right text-success">{agent.resolved}</TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {agent.resolved === 0 ? "-" : `${agent.avgResolutionHours}h`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Panel>
            </div>
          </div>
        )}
      </QueryBoundary>
    </>
  );
}
