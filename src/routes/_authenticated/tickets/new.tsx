import { useMutation } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { PageHeader, Panel } from "@/components/PageHeader";
import { QueryBoundary } from "@/components/States";
import { TicketForm } from "@/components/TicketForm";
import { useRefreshData, useUsers } from "@/hooks/useData";
import { errorMessage } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { api } from "@/services/api";

export const Route = createFileRoute("/_authenticated/tickets/new")({
  head: () => pageHead("Create Ticket", "Create a new support ticket."),
  component: NewTicketPage,
});

function NewTicketPage() {
  const users = useUsers();
  const navigate = useNavigate();
  const refresh = useRefreshData();

  const create = useMutation({
    mutationFn: api.createTicket,
    onSuccess: (ticket) => {
      toast.success(`Ticket #${ticket.ticketNumber} created`);
      refresh();
      navigate({ to: "/tickets/$ticketId", params: { ticketId: ticket._id } });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <>
      <PageHeader title="Create Ticket" subtitle="Log a new customer request." />
      <QueryBoundary query={users}>
        {(list) => (
          <Panel className="max-w-3xl">
            <TicketForm
              users={list}
              submitting={create.isPending}
              onSubmit={(input) => create.mutate(input)}
              onCancel={() => navigate({ to: "/tickets" })}
            />
          </Panel>
        )}
      </QueryBoundary>
    </>
  );
}
