import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { PageHeader } from "@/components/PageHeader";
import { QueryBoundary } from "@/components/States";
import { TicketTable } from "@/components/TicketTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRefreshData, useTickets, useUsers } from "@/hooks/useData";
import { PRIORITY_LABELS, STATUS_LABELS, errorMessage } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { api } from "@/services/api";
import { CATEGORIES, PRIORITIES, STATUSES } from "@/types";
import type { Ticket } from "@/types";

const PAGE_SIZE = 8;
const ALL = "all";

// Search text, filters and page number live in the address bar, so they survive a reload.
const defaults = { q: "", status: ALL, priority: ALL, category: ALL, page: 1 };
const searchSchema = z.object({
  q: z.string().default(defaults.q).catch(defaults.q),
  status: z.string().default(ALL).catch(ALL),
  priority: z.string().default(ALL).catch(ALL),
  category: z.string().default(ALL).catch(ALL),
  page: z.number().default(1).catch(1),
});

export const Route = createFileRoute("/_authenticated/tickets/")({
  validateSearch: searchSchema,
  search: { middlewares: [stripSearchParams(defaults)] },
  head: () => pageHead("Tickets", "Search, filter and manage all support tickets."),
  component: TicketsPage,
});

function TicketsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tickets = useTickets();
  const users = useUsers();
  const refresh = useRefreshData();
  const [toDelete, setToDelete] = useState<Ticket | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteTicket(id),
    onSuccess: () => {
      toast.success("Ticket deleted");
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => setToDelete(null),
  });

  // Changing a filter always returns to the first page.
  function update(changes: Partial<typeof defaults>) {
    navigate({ to: ".", search: (prev) => ({ ...prev, page: 1, ...changes }), replace: true });
  }

  const filters = [
    { key: "status", label: "Status", options: STATUSES.map((s) => [s, STATUS_LABELS[s]]) },
    { key: "priority", label: "Priority", options: PRIORITIES.map((p) => [p, PRIORITY_LABELS[p]]) },
    { key: "category", label: "Category", options: CATEGORIES.map((c) => [c, c]) },
  ] as const;

  return (
    <>
      <PageHeader
        title="Tickets"
        subtitle="Search, filter and manage every support request."
        action={
          <Button asChild variant="premium">
            <Link to="/tickets/new">
              <Plus className="size-4" />
              Create Ticket
            </Link>
          </Button>
        }
      />

      <div className="surface mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_repeat(3,11rem)]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search.q}
            onChange={(e) => update({ q: e.target.value })}
            placeholder="Search by ID, subject or customer"
            aria-label="Search tickets list"
            className="pl-9"
          />
        </div>
        {filters.map((filter) => (
          <Select
            key={filter.key}
            value={search[filter.key]}
            onValueChange={(value) => update({ [filter.key]: value })}
          >
            <SelectTrigger aria-label={`${filter.label} filter`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All {filter.label.toLowerCase()}</SelectItem>
              {filter.options.map(([value, label]) => (
                <SelectItem key={value} value={value ?? ""}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
      </div>

      <QueryBoundary query={tickets}>
        {(all) => {
          const text = search.q.trim().toLowerCase();
          const filtered = all.filter(
            (t) =>
              (search.status === ALL || t.status === search.status) &&
              (search.priority === ALL || t.priority === search.priority) &&
              (search.category === ALL || t.category === search.category) &&
              (text === "" ||
                [t.ticketNumber, t.subject, t.customerName, t.customerEmail]
                  .join(" ")
                  .toLowerCase()
                  .includes(text)),
          );
          const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
          const page = Math.min(Math.max(search.page, 1), pageCount);
          const start = (page - 1) * PAGE_SIZE;
          const visible = filtered.slice(start, start + PAGE_SIZE);

          return (
            <div className="surface overflow-hidden">
              <TicketTable tickets={visible} users={users.data ?? []} onDelete={setToDelete} />

              {filtered.length > 0 ? (
                <div className="flex flex-col items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:flex-row">
                  <p className="text-muted-foreground">
                    Showing {start + 1}-{start + visible.length} of {filtered.length} tickets
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, page: page - 1 }) })}
                    >
                      Previous
                    </Button>
                    <span className="px-2 font-medium">
                      Page {page} of {pageCount}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= pageCount}
                      onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, page: page + 1 }) })}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        }}
      </QueryBoundary>

      <ConfirmationDialog
        open={toDelete !== null}
        title="Delete this ticket?"
        description={`Ticket #${toDelete?.ticketNumber ?? ""} and its conversation will be permanently removed.`}
        onConfirm={() => toDelete && remove.mutate(toDelete._id)}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}
