import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Eye, Loader2, Lock, Pencil, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PriorityBadge, StatusBadge } from "@/components/Badges";
import { Panel } from "@/components/PageHeader";
import { EmptyState, QueryBoundary } from "@/components/States";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useRefreshData, useTemplates, useTicket, useUsers } from "@/hooks/useData";
import {
  STATUS_LABELS,
  errorMessage,
  formatDateTime,
  isFinished,
  isOverdue,
  timeUntil,
} from "@/lib/format";
import { pageHead } from "@/lib/head";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";
import { STATUSES } from "@/types";
import type { MessageType, Status, Ticket } from "@/types";

export const Route = createFileRoute("/_authenticated/tickets/$ticketId")({
  head: () => pageHead("Ticket Details", "Ticket details, conversation and activity history."),
  component: TicketDetailsPage,
});

function TicketDetailsPage() {
  const { ticketId } = Route.useParams();
  const ticket = useTicket(ticketId);

  return (
    <>
      <Link
        to="/tickets"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Back to tickets
      </Link>
      <QueryBoundary query={ticket}>{(data) => <TicketDetails ticket={data} />}</QueryBoundary>
    </>
  );
}

function TicketDetails({ ticket }: { ticket: Ticket }) {
  const users = useUsers();
  const refresh = useRefreshData();
  const agent = users.data?.find((user) => user._id === ticket.assignedTo);
  const overdue = isOverdue(ticket);

  const changeStatus = useMutation({
    mutationFn: (status: Status) => api.updateTicket(ticket._id, { status }),
    onSuccess: () => {
      toast.success("Status updated");
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const details: [string, React.ReactNode][] = [
    ["Customer", ticket.customerName],
    ["Email", ticket.customerEmail],
    ["Category", ticket.category],
    ["Priority", <PriorityBadge key="p" priority={ticket.priority} />],
    ["Assigned agent", agent?.name ?? "Unassigned"],
    ["Created", formatDateTime(ticket.createdAt)],
    [
      "SLA deadline",
      <span key="sla" className={cn(overdue && "font-semibold text-critical")}>
        {formatDateTime(ticket.slaDueAt)}
        {isFinished(ticket) ? "" : ` (${timeUntil(ticket.slaDueAt)})`}
      </span>,
    ],
    ["Resolved", ticket.resolvedAt ? formatDateTime(ticket.resolvedAt) : "Not yet"],
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="min-w-0 space-y-6 lg:col-span-2">
        <Panel>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-primary">#{ticket.ticketNumber}</p>
              <h1 className="mt-1 text-xl font-bold tracking-tight">{ticket.subject}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <StatusBadge status={ticket.status} />
              <Button asChild variant="outline" size="sm">
                <Link to="/tickets/$ticketId/edit" params={{ ticketId: ticket._id }}>
                  <Pencil className="size-3.5" />
                  Edit
                </Link>
              </Button>
            </div>
          </div>
          <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
            {ticket.description}
          </p>
        </Panel>

        <Panel title="Conversation">
          {ticket.messages.length === 0 ? (
            <EmptyState title="No messages yet" text="Send a reply or add an internal note." />
          ) : (
            <ul className="space-y-4">
              {ticket.messages.map((message) => {
                const internal = message.type === "internal_note";
                return (
                  <li
                    key={message._id}
                    className={cn(
                      "rounded-xl border p-4",
                      internal
                        ? "border-dashed border-warning/50 bg-warning/10"
                        : message.authorRole === "customer"
                          ? "bg-muted/60"
                          : "border-primary/20 bg-primary/5",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="text-sm font-semibold">{message.authorName}</span>
                      <span className="capitalize text-muted-foreground">{message.authorRole}</span>
                      <span className="text-muted-foreground">
                        · {formatDateTime(message.createdAt)}
                      </span>
                      <span
                        className={cn(
                          "ml-auto inline-flex items-center gap-1 font-semibold",
                          internal ? "text-warning" : "text-success",
                        )}
                      >
                        {internal ? <Lock className="size-3" /> : <Eye className="size-3" />}
                        {internal ? "Internal note - staff only" : "Visible to customer"}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm">{message.body}</p>
                  </li>
                );
              })}
            </ul>
          )}

          <MessageComposer ticket={ticket} />
        </Panel>
      </div>

      <div className="min-w-0 space-y-6">
        <Panel title="Update Status">
          <Select
            value={ticket.status}
            onValueChange={(value) => changeStatus.mutate(value as Status)}
            disabled={changeStatus.isPending}
          >
            <SelectTrigger aria-label="Ticket status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {STATUS_LABELS[status]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Panel>

        <Panel title="Ticket Information">
          <dl className="space-y-3 text-sm">
            {details.map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-4">
                <dt className="shrink-0 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel title="Activity History">
          <ol className="space-y-4">
            {[...ticket.activity].reverse().map((item) => (
              <li key={item._id} className="flex gap-3">
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
                <div>
                  <p className="text-sm">{item.text}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</p>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </div>
  );
}

/** Box for writing a customer reply or an internal note. */
function MessageComposer({ ticket }: { ticket: Ticket }) {
  const [type, setType] = useState<MessageType>("reply");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const templates = useTemplates();
  const refresh = useRefreshData();
  const internal = type === "internal_note";

  const send = useMutation({
    mutationFn: () => api.addMessage(ticket._id, { body: body.trim(), type }),
    onSuccess: () => {
      toast.success(internal ? "Internal note added" : "Reply sent");
      setBody("");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  function handleSend() {
    if (body.trim().length === 0) {
      setError("Write a message first.");
      return;
    }
    setError("");
    send.mutate();
  }

  function insertTemplate(id: string) {
    const template = templates.data?.find((item) => item._id === id);
    if (template) setBody(template.body.replaceAll("{{customerName}}", ticket.customerName));
  }

  return (
    <div className="mt-6 border-t pt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={type} onValueChange={(value) => setType(value as MessageType)}>
          <TabsList>
            <TabsTrigger value="reply">Reply to customer</TabsTrigger>
            <TabsTrigger value="internal_note">Internal note</TabsTrigger>
          </TabsList>
        </Tabs>
        {!internal && (templates.data?.length ?? 0) > 0 ? (
          <Select value="" onValueChange={insertTemplate}>
            <SelectTrigger className="sm:w-52" aria-label="Insert template">
              <SelectValue placeholder="Insert template" />
            </SelectTrigger>
            <SelectContent>
              {templates.data?.map((template) => (
                <SelectItem key={template._id} value={template._id}>
                  {template.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>

      <Textarea
        rows={4}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        maxLength={2000}
        aria-label={internal ? "Internal note" : "Reply to customer"}
        placeholder={internal ? "Add a note only your team can see..." : "Write a reply to the customer..."}
        className={cn("mt-3", internal && "border-dashed border-warning/60 bg-warning/10")}
      />
      {error ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-critical">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {internal
            ? "Internal notes are never shown to the customer."
            : "This reply will be visible to the customer."}
        </p>
        <Button variant={internal ? "secondary" : "premium"} onClick={handleSend} disabled={send.isPending}>
          {send.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          {internal ? "Add Note" : "Send Reply"}
        </Button>
      </div>
    </div>
  );
}
