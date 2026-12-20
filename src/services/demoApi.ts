// DEMO API. Answers the same calls as httpApi.ts from in-memory demo data,
// so the interface works before the Express backend exists.
// Nothing here talks to a server or a database.

import { buildDemoTemplates, buildDemoTickets, demoUsers, SLA_HOURS } from "@/data/demoData";
import { isFinished, isOverdue, resolvedWithinSla, STATUS_LABELS } from "@/lib/format";
import { PRIORITIES } from "@/types";
import type { Customer, DashboardStats, Reports, Template, Ticket, User } from "@/types";
import type { ApiService } from "./httpApi";

const HOUR = 36e5;
const DAY = 24 * HOUR;
const DEMO_USER = demoUsers[0] as User;

// Built on first use, in the browser.
let store: { tickets: Ticket[]; users: User[]; templates: Template[]; nextId: number } | null = null;

function db() {
  if (!store) {
    store = {
      tickets: buildDemoTickets(),
      users: [...demoUsers],
      templates: buildDemoTemplates(),
      nextId: 1,
    };
  }
  return store;
}

function newId(prefix: string) {
  return `${prefix}-new-${db().nextId++}`;
}

/** Small delay so loading states are visible, like a real network call. */
function respond<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), 250));
}

function findTicket(id: string) {
  const ticket = db().tickets.find((t) => t._id === id);
  if (!ticket) throw new Error("Ticket not found");
  return ticket;
}

function log(ticket: Ticket, text: string) {
  const now = new Date().toISOString();
  ticket.activity.push({ _id: newId("a"), text, createdAt: now });
  ticket.updatedAt = now;
}

function userName(id: string | null) {
  return db().users.find((u) => u._id === id)?.name ?? "Unassigned";
}

function hoursToResolve(ticket: Ticket) {
  if (!ticket.resolvedAt) return 0;
  return (new Date(ticket.resolvedAt).getTime() - new Date(ticket.createdAt).getTime()) / HOUR;
}

function average(values: number[]) {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10) / 10;
}

function priorityCounts(tickets: Ticket[]) {
  return PRIORITIES.map((priority) => ({
    priority,
    count: tickets.filter((t) => t.priority === priority).length,
  }));
}

export const demoApi: ApiService = {
  login: (email, password) => {
    if (password.length < 6) return Promise.reject(new Error("Invalid email or password"));
    return respond({ token: "demo-token", user: { ...DEMO_USER, email } });
  },
  getMe: () => respond(DEMO_USER),

  getTickets: () =>
    respond([...db().tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
  getTicket: (id) => respond(findTicket(id)),

  createTicket: (input) => {
    const now = Date.now();
    const iso = new Date(now).toISOString();
    const highest = Math.max(1000, ...db().tickets.map((t) => Number(t.ticketNumber.slice(3))));
    const ticket: Ticket = {
      ...input,
      _id: newId("t"),
      ticketNumber: `TK-${highest + 1}`,
      status: "open",
      slaDueAt: new Date(now + SLA_HOURS[input.priority] * HOUR).toISOString(),
      resolvedAt: null,
      createdAt: iso,
      updatedAt: iso,
      messages: [],
      activity: [],
    };
    log(ticket, "Ticket created");
    if (input.assignedTo) log(ticket, `Assigned to ${userName(input.assignedTo)}`);
    db().tickets.push(ticket);
    return respond(ticket);
  },

  updateTicket: (id, changes) => {
    const ticket = findTicket(id);
    if (changes.status && changes.status !== ticket.status) {
      log(ticket, `Status changed to ${STATUS_LABELS[changes.status]}`);
      const finished = changes.status === "resolved" || changes.status === "closed";
      ticket.resolvedAt = finished ? (ticket.resolvedAt ?? new Date().toISOString()) : null;
    }
    if (changes.assignedTo !== undefined && changes.assignedTo !== ticket.assignedTo) {
      log(ticket, `Assigned to ${userName(changes.assignedTo)}`);
    }
    if (changes.priority && changes.priority !== ticket.priority) {
      log(ticket, `Priority changed to ${changes.priority}`);
      ticket.slaDueAt = new Date(
        new Date(ticket.createdAt).getTime() + SLA_HOURS[changes.priority] * HOUR,
      ).toISOString();
    }
    Object.assign(ticket, changes);
    ticket.updatedAt = new Date().toISOString();
    return respond(ticket);
  },

  deleteTicket: (id) => {
    db().tickets = db().tickets.filter((t) => t._id !== id);
    return respond(undefined);
  },

  addMessage: (id, input) => {
    const ticket = findTicket(id);
    ticket.messages.push({
      _id: newId("m"),
      authorName: DEMO_USER.name,
      authorRole: "agent",
      type: input.type,
      body: input.body,
      createdAt: new Date().toISOString(),
    });
    log(ticket, input.type === "internal_note" ? "Internal note added" : "Reply sent to customer");
    return respond(ticket);
  },

  getUsers: () => respond(db().users),
  createUser: (input) => {
    const user: User = { ...input, _id: newId("u"), isActive: true };
    db().users.push(user);
    return respond(user);
  },

  getCustomers: () => {
    const byEmail = new Map<string, Customer>();
    for (const ticket of db().tickets) {
      const customer = byEmail.get(ticket.customerEmail) ?? {
        name: ticket.customerName,
        email: ticket.customerEmail,
        totalTickets: 0,
        openTickets: 0,
        resolvedTickets: 0,
      };
      customer.totalTickets += 1;
      if (isFinished(ticket)) customer.resolvedTickets += 1;
      else customer.openTickets += 1;
      byEmail.set(ticket.customerEmail, customer);
    }
    return respond([...byEmail.values()].sort((a, b) => a.name.localeCompare(b.name)));
  },

  getDashboardStats: () => {
    const tickets = db().tickets;
    const now = Date.now();
    const count = (status: Ticket["status"]) => tickets.filter((t) => t.status === status).length;

    // One point per day for the last 7 days.
    const trend = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(now - (6 - i) * DAY).toDateString();
      const sameDay = (iso: string | null) => iso !== null && new Date(iso).toDateString() === day;
      return {
        label: day.slice(0, 3),
        created: tickets.filter((t) => sameDay(t.createdAt)).length,
        resolved: tickets.filter((t) => sameDay(t.resolvedAt)).length,
      };
    });

    const stats: DashboardStats = {
      totals: {
        total: tickets.length,
        open: count("open"),
        inProgress: count("in_progress"),
        waitingCustomer: count("waiting_customer"),
        resolved: count("resolved") + count("closed"),
        overdue: tickets.filter((t) => isOverdue(t, now)).length,
      },
      trend,
      priority: priorityCounts(tickets),
      recentTickets: [...tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5),
      recentActivity: tickets
        .flatMap((t) => t.activity.map((a) => ({ ...a, ticketNumber: t.ticketNumber })))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6),
    };
    return respond(stats);
  },

  getReports: () => {
    const tickets = db().tickets;
    const now = Date.now();
    const finished = tickets.filter((t) => t.resolvedAt);
    const inRange = (iso: string | null, from: number, to: number) => {
      if (!iso) return false;
      const time = new Date(iso).getTime();
      return time > from && time <= to;
    };

    const reports: Reports = {
      ticketsCreated: tickets.length,
      ticketsResolved: finished.length,
      avgResolutionHours: average(finished.map(hoursToResolve)),
      slaCompliance:
        finished.length === 0
          ? 100
          : Math.round((finished.filter(resolvedWithinSla).length / finished.length) * 100),
      // Four weekly buckets, oldest first.
      monthly: Array.from({ length: 4 }, (_, i) => {
        const to = now - (3 - i) * 7 * DAY;
        const from = to - 7 * DAY;
        return {
          label: i === 3 ? "This week" : `${3 - i}w ago`,
          created: tickets.filter((t) => inRange(t.createdAt, from, to)).length,
          resolved: tickets.filter((t) => inRange(t.resolvedAt, from, to)).length,
        };
      }),
      priority: priorityCounts(tickets),
      agentPerformance: db().users.map((user) => {
        const assigned = tickets.filter((t) => t.assignedTo === user._id);
        const resolved = assigned.filter((t) => t.resolvedAt);
        return {
          name: user.name,
          assigned: assigned.length,
          resolved: resolved.length,
          avgResolutionHours: average(resolved.map(hoursToResolve)),
        };
      }),
      resolutionTime: PRIORITIES.map((priority) => ({
        label: priority,
        hours: average(finished.filter((t) => t.priority === priority).map(hoursToResolve)),
      })),
    };
    return respond(reports);
  },

  getTemplates: () => respond(db().templates),
  createTemplate: (input) => {
    const template: Template = { ...input, _id: newId("tpl"), updatedAt: new Date().toISOString() };
    db().templates.push(template);
    return respond(template);
  },
  updateTemplate: (id, input) => {
    const template = db().templates.find((t) => t._id === id);
    if (!template) throw new Error("Template not found");
    Object.assign(template, input, { updatedAt: new Date().toISOString() });
    return respond(template);
  },
  deleteTemplate: (id) => {
    db().templates = db().templates.filter((t) => t._id !== id);
    return respond(undefined);
  },
};
