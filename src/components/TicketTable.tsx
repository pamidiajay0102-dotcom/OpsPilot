import { Link } from "@tanstack/react-router";
import { Eye, Pencil, Trash2 } from "lucide-react";

import { PriorityBadge, StatusBadge } from "@/components/Badges";
import { EmptyState } from "@/components/States";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import type { Ticket, User } from "@/types";

interface TicketTableProps {
  tickets: Ticket[];
  /** Needed to show agent names. Leave out together with `compact`. */
  users?: User[];
  /** Short version for the dashboard: fewer columns, view action only. */
  compact?: boolean;
  onDelete?: (ticket: Ticket) => void;
}

export function TicketTable({ tickets, users = [], compact = false, onDelete }: TicketTableProps) {
  if (tickets.length === 0) {
    return <EmptyState title="No tickets found" text="Try changing the search or filters." />;
  }

  const agentName = (id: string | null) => users.find((u) => u._id === id)?.name ?? "Unassigned";

  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/60 hover:bg-muted/60">
          <TableHead>Ticket ID</TableHead>
          <TableHead>Subject</TableHead>
          <TableHead>Customer</TableHead>
          {compact ? null : <TableHead>Category</TableHead>}
          <TableHead>Priority</TableHead>
          <TableHead>Status</TableHead>
          {compact ? null : <TableHead>Assigned Agent</TableHead>}
          {compact ? null : <TableHead>Created</TableHead>}
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tickets.map((ticket) => (
          <TableRow key={ticket._id}>
            <TableCell className="whitespace-nowrap font-semibold">#{ticket.ticketNumber}</TableCell>
            <TableCell className="max-w-64 truncate">{ticket.subject}</TableCell>
            <TableCell className="whitespace-nowrap">{ticket.customerName}</TableCell>
            {compact ? null : <TableCell className="whitespace-nowrap">{ticket.category}</TableCell>}
            <TableCell>
              <PriorityBadge priority={ticket.priority} />
            </TableCell>
            <TableCell>
              <StatusBadge status={ticket.status} />
            </TableCell>
            {compact ? null : (
              <TableCell className="whitespace-nowrap">{agentName(ticket.assignedTo)}</TableCell>
            )}
            {compact ? null : (
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {formatDate(ticket.createdAt)}
              </TableCell>
            )}
            <TableCell>
              <div className="flex justify-end gap-1">
                <Button asChild variant="ghost" size="icon" className="size-8">
                  <Link
                    to="/tickets/$ticketId"
                    params={{ ticketId: ticket._id }}
                    aria-label={`View ${ticket.ticketNumber}`}
                  >
                    <Eye className="size-4" />
                  </Link>
                </Button>
                {compact ? null : (
                  <Button asChild variant="ghost" size="icon" className="size-8">
                    <Link
                      to="/tickets/$ticketId/edit"
                      params={{ ticketId: ticket._id }}
                      aria-label={`Edit ${ticket.ticketNumber}`}
                    >
                      <Pencil className="size-4" />
                    </Link>
                  </Button>
                )}
                {onDelete ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-critical hover:bg-critical/10 hover:text-critical"
                    onClick={() => onDelete(ticket)}
                    aria-label={`Delete ${ticket.ticketNumber}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                ) : null}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
