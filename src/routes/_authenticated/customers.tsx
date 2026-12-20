import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { z } from "zod";

import { PageHeader } from "@/components/PageHeader";
import { EmptyState, QueryBoundary } from "@/components/States";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCustomers } from "@/hooks/useData";
import { initials } from "@/lib/format";
import { pageHead } from "@/lib/head";

const searchSchema = z.object({ q: z.string().default("").catch("") });

export const Route = createFileRoute("/_authenticated/customers")({
  validateSearch: searchSchema,
  search: { middlewares: [stripSearchParams({ q: "" })] },
  head: () => pageHead("Customers", "Customers and their ticket history."),
  component: CustomersPage,
});

function CustomersPage() {
  const { q } = Route.useSearch();
  const navigate = Route.useNavigate();
  const customers = useCustomers();

  return (
    <>
      <PageHeader title="Customers" subtitle="Everyone who has contacted support." />

      <div className="surface mb-4 p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => navigate({ to: ".", search: { q: e.target.value }, replace: true })}
            placeholder="Search by name or email"
            aria-label="Search customers"
            className="pl-9"
          />
        </div>
      </div>

      <QueryBoundary query={customers}>
        {(all) => {
          const text = q.trim().toLowerCase();
          const filtered = all.filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(text));

          return (
            <div className="surface overflow-hidden">
              {filtered.length === 0 ? (
                <EmptyState title="No customers found" text="Try a different search." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/60 hover:bg-muted/60">
                      <TableHead>Customer</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead className="text-right">Total Tickets</TableHead>
                      <TableHead className="text-right">Open</TableHead>
                      <TableHead className="text-right">Resolved</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((customer) => (
                      <TableRow key={customer.email}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-bold text-primary">
                              {initials(customer.name)}
                            </span>
                            <span className="whitespace-nowrap font-semibold">{customer.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{customer.email}</TableCell>
                        <TableCell className="text-right font-semibold">
                          {customer.totalTickets}
                        </TableCell>
                        <TableCell className="text-right text-info">{customer.openTickets}</TableCell>
                        <TableCell className="text-right text-success">
                          {customer.resolvedTickets}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          );
        }}
      </QueryBoundary>
    </>
  );
}
