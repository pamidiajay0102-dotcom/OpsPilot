// REAL API. Every request to the Express backend goes through this file.

import axios from "axios";

import type {
  Customer,
  DashboardStats,
  LoginResponse,
  Message,
  Priority,
  Reports,
  Status,
  Template,
  TemplateInput,
  Ticket,
  TicketInput,
  User,
} from "@/types";
import { API_URL, TOKEN_KEY } from "./config";

export type TicketUpdate = Partial<TicketInput> & { status?: Status };
export type MessageInput = Pick<Message, "body" | "type">;
export type UserInput = Pick<User, "name" | "email" | "role"> & { password: string };

interface BackendEnvelope<T> {
  status: "success";
  data: T;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface BackendUser {
  id: string;
  name: string;
  email: string;
  role: "admin" | "agent";
  isActive: boolean;
}

interface BackendTicket {
  id: string;
  ticketNumber: number;
  reference: string;
  title: string;
  description: string;
  status: Status;
  priority: "low" | "medium" | "high" | "urgent";
  requester: { name: string; email: string };
  assignee: BackendUser | string | null;
  resolvedAt: string | null;
  firstResponseDueAt: string | null;
  resolutionDueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface BackendMessage {
  id: string;
  author: BackendUser;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

interface BackendActivity {
  id: string;
  actor: BackendUser;
  type:
    | "ticket_created"
    | "ticket_updated"
    | "status_changed"
    | "priority_changed"
    | "assigned"
    | "unassigned"
    | "message_added";
  details: Record<string, unknown>;
  createdAt: string;
}

interface BackendTemplate {
  id: string;
  name: string;
  category: string;
  body: string;
  updatedAt: string;
}

interface BackendCustomer {
  id: string;
  name: string;
  email: string;
}

interface BackendDashboard {
  tickets: {
    total: number;
    byStatus: Record<Status, number>;
    unassignedOpen: number;
  };
  sla: { overdue: number };
}

interface BackendAnalytics {
  totals: { created: number; resolved: number };
  byPriority: Record<
    "low" | "medium" | "high" | "urgent",
    {
      total: number;
      resolved: number;
      avgResolutionHours: number | null;
    }
  >;
  volume: { date: string; created: number; resolved: number }[];
}

interface BackendSlaReport {
  overall: {
    resolution: { complianceRate: number | null };
  };
}

interface BackendAgentReport {
  agents: {
    name: string;
    open: number;
    resolved: number;
    avgResolutionHours: number | null;
  }[];
}

const http = axios.create({ baseURL: API_URL });

// Send the JWT with every request.
http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// An expired or invalid token sends the user back to the login page.
http.interceptors.response.use(
  (response) => response,
  (error) => {
    const onLoginPage = window.location.pathname === "/login";
    if (error?.response?.status === 401 && !onLoginPage) {
      localStorage.removeItem(TOKEN_KEY);
      window.location.assign("/login");
    }
    return Promise.reject(error);
  },
);

function mapUser(user: BackendUser): User {
  return {
    _id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
  };
}

function mapPriority(priority: BackendTicket["priority"]): Priority {
  return priority === "urgent" ? "critical" : priority;
}

function toBackendPriority(priority: Priority): BackendTicket["priority"] {
  return priority === "critical" ? "urgent" : priority;
}

function mapMessage(message: BackendMessage): Message {
  return {
    _id: message.id,
    authorName: message.author?.name ?? "Support team",
    authorRole: "agent",
    type: message.isInternal ? "internal_note" : "reply",
    body: message.body,
    createdAt: message.createdAt,
  };
}

function activityText(activity: BackendActivity): string {
  const details = activity.details ?? {};
  switch (activity.type) {
    case "ticket_created":
      return "Ticket created";
    case "ticket_updated":
      return "Ticket updated";
    case "status_changed":
      return `Status changed to ${String(details["to"] ?? "unknown")}`;
    case "priority_changed":
      return `Priority changed to ${String(details["to"] ?? "unknown")}`;
    case "assigned":
      return `Assigned to ${String(details["toName"] ?? "an agent")}`;
    case "unassigned":
      return details["fromName"]
        ? `Unassigned from ${String(details["fromName"])}`
        : "Ticket unassigned";
    case "message_added":
      return "Message added";
  }
}

function mapActivity(activity: BackendActivity): Ticket["activity"][number] {
  return {
    _id: activity.id,
    text: activityText(activity),
    createdAt: activity.createdAt,
  };
}

function mapTicket(
  ticket: BackendTicket,
  messages: BackendMessage[] = [],
  activity: BackendActivity[] = [],
): Ticket {
  const assignedTo =
    typeof ticket.assignee === "string" ? ticket.assignee : (ticket.assignee?.id ?? null);

  return {
    _id: ticket.id,
    ticketNumber: ticket.reference ?? `TKT-${ticket.ticketNumber}`,
    subject: ticket.title,
    description: ticket.description,
    customerName: ticket.requester.name,
    customerEmail: ticket.requester.email,
    category: "General",
    priority: mapPriority(ticket.priority),
    status: ticket.status,
    assignedTo,
    slaDueAt: ticket.resolutionDueAt ?? ticket.firstResponseDueAt ?? ticket.createdAt,
    resolvedAt: ticket.resolvedAt,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    messages: messages.map(mapMessage),
    activity: activity.map(mapActivity),
  };
}

function mapTemplate(template: BackendTemplate): Template {
  return {
    _id: template.id,
    title: template.name,
    category: template.category,
    body: template.body,
    updatedAt: template.updatedAt,
  };
}

async function getAllPages<T>(path: string): Promise<T[]> {
  const rows: T[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const response = await http.get<BackendEnvelope<T[]>>(path, {
      params: { page, limit: 100 },
    });
    rows.push(...response.data.data);
    totalPages = response.data.pagination?.totalPages ?? 1;
    page += 1;
  } while (page <= totalPages);

  return rows;
}

async function getTicketRaw(id: string): Promise<BackendTicket> {
  const response = await http.get<BackendEnvelope<BackendTicket>>(`/tickets/${id}`);
  return response.data.data;
}

async function getTicket(id: string): Promise<Ticket> {
  const [ticket, messages, activity] = await Promise.all([
    getTicketRaw(id),
    getAllPages<BackendMessage>(`/tickets/${id}/messages`),
    getAllPages<BackendActivity>(`/tickets/${id}/activity`),
  ]);
  return mapTicket(ticket, messages, activity);
}

async function getTickets(): Promise<Ticket[]> {
  const tickets = await getAllPages<BackendTicket>("/tickets");
  return tickets.map((ticket) => mapTicket(ticket));
}

async function createTicket(input: TicketInput): Promise<Ticket> {
  const response = await http.post<BackendEnvelope<BackendTicket>>("/tickets", {
    title: input.subject,
    description: input.description,
    requester: { name: input.customerName, email: input.customerEmail },
    priority: toBackendPriority(input.priority),
  });
  const created = response.data.data;

  if (input.assignedTo) {
    await http.put<BackendEnvelope<BackendTicket>>(`/tickets/${created.id}/assignee`, {
      assigneeId: input.assignedTo,
    });
  }

  return getTicket(created.id);
}

async function updateTicket(id: string, changes: TicketUpdate): Promise<Ticket> {
  const patch: Record<string, unknown> = {};
  if (changes.subject !== undefined) patch["title"] = changes.subject;
  if (changes.description !== undefined) patch["description"] = changes.description;
  if (changes.status !== undefined) patch["status"] = changes.status;
  if (changes.priority !== undefined) {
    patch["priority"] = toBackendPriority(changes.priority);
  }
  if (changes.customerName !== undefined || changes.customerEmail !== undefined) {
    patch["requester"] = {
      ...(changes.customerName !== undefined ? { name: changes.customerName } : {}),
      ...(changes.customerEmail !== undefined ? { email: changes.customerEmail } : {}),
    };
  }

  if (Object.keys(patch).length > 0) {
    await http.patch<BackendEnvelope<BackendTicket>>(`/tickets/${id}`, patch);
  }
  if (changes.assignedTo !== undefined) {
    await http.put<BackendEnvelope<BackendTicket>>(`/tickets/${id}/assignee`, {
      assigneeId: changes.assignedTo,
    });
  }

  return getTicket(id);
}

async function deleteTicket(id: string): Promise<void> {
  await http.delete(`/tickets/${id}`);
}

async function addMessage(id: string, input: MessageInput): Promise<Ticket> {
  await http.post<BackendEnvelope<BackendMessage>>(`/tickets/${id}/messages`, {
    body: input.body,
    isInternal: input.type === "internal_note",
  });
  return getTicket(id);
}

async function getUsers(): Promise<User[]> {
  const users = await getAllPages<BackendUser>("/agents");
  return users.map(mapUser);
}

async function createUser(input: UserInput): Promise<User> {
  const response = await http.post<BackendEnvelope<BackendUser>>("/agents", {
    name: input.name,
    email: input.email,
    password: input.password,
  });
  return mapUser(response.data.data);
}

async function getCustomers(): Promise<Customer[]> {
  const [customers, tickets] = await Promise.all([
    getAllPages<BackendCustomer>("/customers"),
    getTickets(),
  ]);

  return customers
    .map((customer) => {
      const customerTickets = tickets.filter(
        (ticket) => ticket.customerEmail.toLowerCase() === customer.email.toLowerCase(),
      );
      return {
        name: customer.name,
        email: customer.email,
        totalTickets: customerTickets.length,
        openTickets: customerTickets.filter(
          (ticket) => ticket.status === "open" || ticket.status === "in_progress",
        ).length,
        resolvedTickets: customerTickets.filter(
          (ticket) => ticket.status === "resolved" || ticket.status === "closed",
        ).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function dayLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: "short" });
}

async function getDashboardStats(): Promise<DashboardStats> {
  const [response, tickets] = await Promise.all([
    http.get<BackendEnvelope<BackendDashboard>>("/dashboard/stats"),
    getTickets(),
  ]);
  const backend = response.data.data;
  const now = startOfDay(new Date());
  const trend = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now);
    date.setUTCDate(date.getUTCDate() - (6 - index));
    const day = date.toISOString().slice(0, 10);
    return {
      label: dayLabel(date),
      created: tickets.filter((ticket) => ticket.createdAt.slice(0, 10) === day).length,
      resolved: tickets.filter((ticket) => ticket.resolvedAt?.slice(0, 10) === day).length,
    };
  });

  const recentTickets = [...tickets]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);
  const detailedRecent = await Promise.all(recentTickets.map((ticket) => getTicket(ticket._id)));
  const recentActivity = detailedRecent
    .flatMap((ticket) =>
      ticket.activity.map((activity) => ({
        ...activity,
        ticketNumber: ticket.ticketNumber,
      })),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 6);

  return {
    totals: {
      total: backend.tickets.total,
      open: backend.tickets.byStatus.open,
      inProgress: backend.tickets.byStatus.in_progress,
      waitingCustomer: 0,
      resolved: backend.tickets.byStatus.resolved + backend.tickets.byStatus.closed,
      overdue: backend.sla.overdue,
    },
    trend,
    priority: ["low", "medium", "high", "critical"].map((priority) => ({
      priority: priority as Priority,
      count: tickets.filter((ticket) => ticket.priority === priority).length,
    })),
    recentTickets,
    recentActivity,
  };
}

function average(values: number[]): number {
  return values.length === 0
    ? 0
    : Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
}

function resolutionHours(ticket: Ticket): number {
  if (!ticket.resolvedAt) return 0;
  return (new Date(ticket.resolvedAt).getTime() - new Date(ticket.createdAt).getTime()) / 36e5;
}

async function getAgentReportFallback(): Promise<BackendAgentReport> {
  const [users, tickets] = await Promise.all([getUsers(), getTickets()]);
  return {
    agents: users.map((user) => {
      const assigned = tickets.filter((ticket) => ticket.assignedTo === user._id);
      const resolved = assigned.filter((ticket) => ticket.resolvedAt);
      return {
        name: user.name,
        open: assigned.filter((ticket) => !ticket.resolvedAt).length,
        resolved: resolved.length,
        avgResolutionHours: resolved.length > 0 ? average(resolved.map(resolutionHours)) : null,
      };
    }),
  };
}

async function getReports(): Promise<Reports> {
  const [analyticsResponse, slaResponse, agentResponse] = await Promise.all([
    http.get<BackendEnvelope<BackendAnalytics>>("/analytics/tickets"),
    http.get<BackendEnvelope<BackendSlaReport>>("/reports/sla"),
    http.get<BackendEnvelope<BackendAgentReport>>("/reports/agents").catch((error: unknown) => {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        return getAgentReportFallback().then((data) => ({
          data: { status: "success" as const, data },
        }));
      }
      throw error;
    }),
  ]);

  const analytics = analyticsResponse.data.data;
  const sla = slaResponse.data.data;
  const agentReport = agentResponse.data.data;
  const monthly = Array.from({ length: 4 }, (_, index) => {
    const end = analytics.volume.length - index * 7;
    const volume = analytics.volume.slice(Math.max(0, end - 7), end);
    return {
      label: index === 0 ? "This week" : `${index}w ago`,
      created: volume.reduce((sum, item) => sum + item.created, 0),
      resolved: volume.reduce((sum, item) => sum + item.resolved, 0),
    };
  });

  const priority = ["low", "medium", "high", "critical"].map((priority) => {
    const backendKey = priority === "critical" ? "urgent" : priority;
    return {
      priority: priority as Priority,
      count: analytics.byPriority[backendKey as keyof BackendAnalytics["byPriority"]].total,
    };
  });

  const resolutionTime = ["low", "medium", "high", "critical"].map((priority) => {
    const backendKey = priority === "critical" ? "urgent" : priority;
    return {
      label: priority,
      hours:
        analytics.byPriority[backendKey as keyof BackendAnalytics["byPriority"]]
          .avgResolutionHours ?? 0,
    };
  });

  const resolutionRows = ["low", "medium", "high", "urgent"].map(
    (key) => analytics.byPriority[key as keyof BackendAnalytics["byPriority"]],
  );
  const resolvedCount = resolutionRows.reduce((sum, row) => sum + row.resolved, 0);
  const avgResolutionHours =
    resolvedCount === 0
      ? 0
      : resolutionRows.reduce((sum, row) => sum + (row.avgResolutionHours ?? 0) * row.resolved, 0) /
        resolvedCount;

  return {
    ticketsCreated: analytics.totals.created,
    ticketsResolved: analytics.totals.resolved,
    avgResolutionHours: Math.round(avgResolutionHours * 100) / 100,
    slaCompliance: sla.overall.resolution.complianceRate ?? 100,
    monthly,
    priority,
    agentPerformance: agentReport.agents.map((agent) => ({
      name: agent.name,
      assigned: agent.open + agent.resolved,
      resolved: agent.resolved,
      avgResolutionHours: agent.avgResolutionHours ?? 0,
    })),
    resolutionTime,
  };
}

async function getTemplates(): Promise<Template[]> {
  const templates = await getAllPages<BackendTemplate>("/templates");
  return templates.map(mapTemplate);
}

async function createTemplate(input: TemplateInput): Promise<Template> {
  const response = await http.post<BackendEnvelope<BackendTemplate>>("/templates", {
    name: input.title,
    category: input.category,
    body: input.body,
  });
  return mapTemplate(response.data.data);
}

async function updateTemplate(id: string, input: TemplateInput): Promise<Template> {
  const response = await http.patch<BackendEnvelope<BackendTemplate>>(`/templates/${id}`, {
    name: input.title,
    category: input.category,
    body: input.body,
  });
  return mapTemplate(response.data.data);
}

async function deleteTemplate(id: string): Promise<void> {
  await http.delete(`/templates/${id}`);
}

export const httpApi = {
  // Auth
  login: async (email: string, password: string) => {
    const response = await http.post<{ status: "success"; token: string; user: BackendUser }>(
      "/auth/login",
      { email, password },
    );
    return {
      token: response.data.token,
      user: mapUser(response.data.user),
    } satisfies LoginResponse;
  },
  getMe: async () => {
    const response = await http.get<{ status: "success"; user: BackendUser }>("/auth/me");
    return mapUser(response.data.user);
  },

  getTickets,
  getTicket,
  createTicket,
  updateTicket,
  deleteTicket,
  addMessage,
  getUsers,
  createUser,
  getCustomers,
  getDashboardStats,
  getReports,
  getTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
};

export type ApiService = typeof httpApi;
