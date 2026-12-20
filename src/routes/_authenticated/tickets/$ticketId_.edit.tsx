import { useMutation } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { PageHeader, Panel } from "@/components/PageHeader";
import { QueryBoundary } from "@/components/States";
import { TicketForm } from "@/components/TicketForm";
import { useRefreshData, useTicket, useUsers } from "@/hooks/useData";
import { errorMessage } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { api } from "@/services/api";
import type { TicketInput } from "@/types";

export const Route = createFileRoute("/_authenticated/tickets/$ticketId_/edit")({
  head: () => pageHead("Edit Ticket", "Edit the details of a support ticket."),
  component: EditTicketPage,
});

function EditTicketPage() {
  const { ticketId } = Route.useParams();
  const ticket = useTicket(ticketId);
  const users = useUsers();
  const navigate = useNavigate();
  const refresh = useRefreshData();
  const backToTicket = () => navigate({ to: "/tickets/$ticketId", params: { ticketId } });

  const save = useMutation({
    mutationFn: (input: TicketInput) => api.updateTicket(ticketId, input),
    onSuccess: () => {
      toast.success("Ticket updated");
      refresh();
      backToTicket();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <>
      <PageHeader title="Edit Ticket" subtitle="Update the ticket details." />
      <QueryBoundary query={ticket}>
        {(data) => (
          <Panel className="max-w-3xl">
            <TicketForm
              ticket={data}
              users={users.data ?? []}
              submitting={save.isPending}
              onSubmit={(input) => save.mutate(input)}
              onCancel={backToTicket}
            />
          </Panel>
        )}
      </QueryBoundary>
    </>
  );
}
