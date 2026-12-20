import type { Priority, Status, Ticket } from "@/types";

export const STATUS_LABELS: Record<Status, string> = {
  open: "Open",
  in_progress: "In Progress",
  waiting_customer: "Waiting for Customer",
  resolved: "Resolved",
  closed: "Closed",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function isFinished(ticket: Ticket) {
  return ticket.status === "resolved" || ticket.status === "closed";
}

/** A ticket is overdue when it is still being worked on after its SLA deadline. */
export function isOverdue(ticket: Ticket, now = Date.now()) {
  return !isFinished(ticket) && new Date(ticket.slaDueAt).getTime() < now;
}

/** A finished ticket met its SLA when it was resolved before the deadline. */
export function resolvedWithinSla(ticket: Ticket) {
  if (!ticket.resolvedAt) return false;
  return new Date(ticket.resolvedAt).getTime() <= new Date(ticket.slaDueAt).getTime();
}

/** "in 3h", "2d overdue" style text for an SLA deadline. */
export function timeUntil(iso: string, now = Date.now()) {
  const diff = new Date(iso).getTime() - now;
  const hours = Math.round(Math.abs(diff) / 36e5);
  const text = hours >= 48 ? `${Math.round(hours / 24)}d` : `${Math.max(hours, 1)}h`;
  return diff < 0 ? `${text} overdue` : `in ${text}`;
}

export function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Turns any thrown value (including axios errors) into a readable message. */
export function errorMessage(error: unknown) {
  if (typeof error === "object" && error !== null && "response" in error) {
    const data = (error as { response?: { data?: { message?: string } } }).response?.data;
    if (data?.message) return data.message;
  }
  if (error instanceof Error) {
    if (error.message === "Network Error") {
      return "Could not reach the server. Check that the backend is running.";
    }
    return error.message;
  }
  return "Something went wrong. Please try again.";
}
