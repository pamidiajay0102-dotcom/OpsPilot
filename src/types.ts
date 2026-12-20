// Shared data shapes. They mirror what the Express + MongoDB backend is expected to return.

export type Priority = "low" | "medium" | "high" | "critical";
export type Status = "open" | "in_progress" | "waiting_customer" | "resolved" | "closed";
export type MessageType = "reply" | "internal_note";

export const PRIORITIES: Priority[] = ["low", "medium", "high", "critical"];
export const STATUSES: Status[] = ["open", "in_progress", "waiting_customer", "resolved", "closed"];
export const CATEGORIES = ["Billing", "Technical", "Account", "Feature Request", "General"];

export interface User {
  _id: string;
  name: string;
  email: string;
  role: "admin" | "agent";
  isActive: boolean;
}

export interface Message {
  _id: string;
  authorName: string;
  authorRole: "agent" | "customer";
  type: MessageType;
  body: string;
  createdAt: string;
}

export interface Activity {
  _id: string;
  text: string;
  createdAt: string;
}

export interface Ticket {
  _id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  customerName: string;
  customerEmail: string;
  category: string;
  priority: Priority;
  status: Status;
  /** _id of the assigned user, or null when unassigned */
  assignedTo: string | null;
  slaDueAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
  activity: Activity[];
}

/** Fields sent by the create / edit ticket form */
export interface TicketInput {
  customerName: string;
  customerEmail: string;
  subject: string;
  description: string;
  category: string;
  priority: Priority;
  assignedTo: string | null;
}

export interface Customer {
  name: string;
  email: string;
  totalTickets: number;
  openTickets: number;
  resolvedTickets: number;
}

export interface Template {
  _id: string;
  title: string;
  category: string;
  body: string;
  updatedAt: string;
}

export interface TemplateInput {
  title: string;
  category: string;
  body: string;
}

export interface DashboardStats {
  totals: {
    total: number;
    open: number;
    inProgress: number;
    waitingCustomer: number;
    resolved: number;
    overdue: number;
  };
  trend: { label: string; created: number; resolved: number }[];
  priority: { priority: Priority; count: number }[];
  recentTickets: Ticket[];
  recentActivity: (Activity & { ticketNumber: string })[];
}

export interface Reports {
  ticketsCreated: number;
  ticketsResolved: number;
  avgResolutionHours: number;
  slaCompliance: number;
  monthly: { label: string; created: number; resolved: number }[];
  priority: { priority: Priority; count: number }[];
  agentPerformance: { name: string; assigned: number; resolved: number; avgResolutionHours: number }[];
  resolutionTime: { label: string; hours: number }[];
}

export interface LoginResponse {
  token: string;
  user: User;
}
