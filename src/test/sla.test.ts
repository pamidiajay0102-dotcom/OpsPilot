import { describe, expect, it } from "vitest";

import { isOverdue, resolvedWithinSla } from "@/lib/format";
import type { Ticket } from "@/types";

const NOW = new Date("2026-01-10T12:00:00Z").getTime();

function ticket(changes: Partial<Ticket>): Ticket {
  return {
    _id: "t1",
    ticketNumber: "TK-1001",
    subject: "Test",
    description: "Test ticket",
    customerName: "Test Customer",
    customerEmail: "test@example.com",
    category: "General",
    priority: "medium",
    status: "open",
    assignedTo: null,
    slaDueAt: "2026-01-10T10:00:00Z",
    resolvedAt: null,
    createdAt: "2026-01-09T10:00:00Z",
    updatedAt: "2026-01-09T10:00:00Z",
    messages: [],
    activity: [],
    ...changes,
  };
}

describe("SLA rules", () => {
  it("marks an unfinished ticket past its deadline as overdue", () => {
    expect(isOverdue(ticket({ status: "in_progress" }), NOW)).toBe(true);
  });

  it("does not mark an unfinished ticket before its deadline as overdue", () => {
    expect(isOverdue(ticket({ slaDueAt: "2026-01-10T14:00:00Z" }), NOW)).toBe(false);
  });

  it("never marks resolved or closed tickets as overdue", () => {
    expect(isOverdue(ticket({ status: "resolved" }), NOW)).toBe(false);
    expect(isOverdue(ticket({ status: "closed" }), NOW)).toBe(false);
  });

  it("counts a ticket as within SLA only when resolved before the deadline", () => {
    expect(resolvedWithinSla(ticket({ resolvedAt: "2026-01-10T09:00:00Z" }))).toBe(true);
    expect(resolvedWithinSla(ticket({ resolvedAt: "2026-01-10T11:00:00Z" }))).toBe(false);
    expect(resolvedWithinSla(ticket({}))).toBe(false);
  });
});
