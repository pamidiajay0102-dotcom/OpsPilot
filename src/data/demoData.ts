// DEMO DATA ONLY.
// Nothing in this file comes from MongoDB or the Express backend. It exists so the
// interface can be previewed before the backend is connected. It is only used when
// demo mode is on (see src/services/config.ts) and lives in the browser's memory,
// so every change is lost on page reload.

import type { Message, Priority, Status, Template, Ticket, User } from "@/types";

const HOUR = 36e5;
const DAY = 24 * HOUR;

/** Hours allowed before the SLA deadline, per priority. */
export const SLA_HOURS: Record<Priority, number> = { critical: 4, high: 8, medium: 24, low: 72 };

export const demoUsers: User[] = [
  { _id: "u1", name: "Ajay Babu", email: "ajay@opspilot.dev", role: "admin", isActive: true },
  { _id: "u2", name: "Meera Nair", email: "meera@opspilot.dev", role: "agent", isActive: true },
  { _id: "u3", name: "Karthik Rao", email: "karthik@opspilot.dev", role: "agent", isActive: true },
  { _id: "u4", name: "Divya Menon", email: "divya@opspilot.dev", role: "agent", isActive: true },
  { _id: "u5", name: "Sanjay Patel", email: "sanjay@opspilot.dev", role: "agent", isActive: false },
];

const customers: [string, string][] = [
  ["Priya Sharma", "priya.sharma@example.com"],
  ["Rahul Mehta", "rahul.mehta@example.com"],
  ["Sneha Reddy", "sneha.reddy@example.com"],
  ["Arjun Singh", "arjun.singh@example.com"],
  ["Neha Kapoor", "neha.kapoor@example.com"],
  ["Vikram Iyer", "vikram.iyer@example.com"],
  ["Ananya Das", "ananya.das@example.com"],
  ["Rohan Gupta", "rohan.gupta@example.com"],
];

// subject, customer index, category, priority, status, agent index (-1 = unassigned),
// created (days ago), resolved after (hours, 0 = not resolved)
type Seed = [string, number, string, Priority, Status, number, number, number];

const seeds: Seed[] = [
  ["Payment not reflecting in account", 0, "Billing", "high", "open", 1, 0.1, 0],
  ["App crashing on login", 1, "Technical", "critical", "in_progress", 2, 0.05, 0],
  ["Refund status for order 8841", 2, "Billing", "medium", "open", 3, 0.3, 0],
  ["Not receiving notification emails", 3, "Technical", "low", "resolved", 1, 1.5, 20],
  ["Feature request: dark mode", 4, "Feature Request", "medium", "in_progress", 2, 1, 0],
  ["Unable to reset password", 5, "Account", "high", "waiting_customer", 3, 0.6, 0],
  ["Invoice shows wrong tax amount", 6, "Billing", "medium", "resolved", 1, 2, 30],
  ["Dashboard loads very slowly", 7, "Technical", "high", "open", -1, 1.2, 0],
  ["Change the email on my account", 0, "Account", "low", "resolved", 3, 2.5, 12],
  ["Double charged for subscription", 1, "Billing", "critical", "resolved", 1, 3, 3],
  ["Export to CSV is missing columns", 2, "Technical", "medium", "waiting_customer", 2, 2.2, 0],
  ["How do I add team members?", 3, "General", "low", "closed", 3, 4, 6],
  ["Two-factor code never arrives", 4, "Account", "high", "resolved", 2, 4.5, 11],
  ["Request for annual billing", 5, "Billing", "low", "open", 1, 3.5, 0],
  ["Mobile app shows blank screen", 6, "Technical", "critical", "in_progress", 2, 0.4, 0],
  ["Feature request: bulk ticket import", 7, "Feature Request", "low", "open", -1, 5, 0],
  ["Cannot upload attachments", 0, "Technical", "medium", "resolved", 3, 6, 18],
  ["Account locked after failed logins", 1, "Account", "high", "resolved", 1, 7, 5],
  ["Coupon code not applied", 2, "Billing", "medium", "resolved", 2, 9, 40],
  ["Search returns no results", 3, "Technical", "medium", "closed", 3, 11, 16],
  ["Need a copy of last year's invoices", 4, "Billing", "low", "resolved", 1, 13, 50],
  ["Webhook deliveries failing", 5, "Technical", "critical", "resolved", 2, 15, 6],
  ["Update company name on invoices", 6, "Account", "low", "resolved", 3, 18, 30],
  ["Slow response from support", 7, "General", "medium", "closed", 1, 21, 22],
  ["Integration with Slack disconnects", 0, "Technical", "high", "resolved", 2, 24, 7],
  ["Plan downgrade did not take effect", 1, "Billing", "high", "resolved", 3, 27, 14],
];

function message(
  id: string,
  authorName: string,
  authorRole: Message["authorRole"],
  type: Message["type"],
  body: string,
  createdAt: number,
): Message {
  return { _id: id, authorName, authorRole, type, body, createdAt: new Date(createdAt).toISOString() };
}

/** Builds the demo tickets relative to the current time. Call in the browser only. */
export function buildDemoTickets(): Ticket[] {
  const now = Date.now();

  return seeds.map((seed, index) => {
    const [subject, customerIndex, category, priority, status, agentIndex, daysAgo, resolvedAfter] =
      seed;
    const customer = customers[customerIndex] ?? ["Unknown", "unknown@example.com"];
    const agent = agentIndex >= 0 ? demoUsers[agentIndex] : undefined;
    const created = now - daysAgo * DAY;
    const resolved = resolvedAfter > 0 ? created + resolvedAfter * HOUR : null;
    const id = `t${index + 1}`;

    const messages: Message[] = [
      message(
        `${id}-m1`,
        customer[0],
        "customer",
        "reply",
        `Hi team, I need help with this: ${subject.toLowerCase()}. Please look into it.`,
        created,
      ),
    ];
    const activity = [{ _id: `${id}-a1`, text: "Ticket created", createdAt: new Date(created).toISOString() }];

    if (agent) {
      activity.push({
        _id: `${id}-a2`,
        text: `Assigned to ${agent.name}`,
        createdAt: new Date(created + 10 * 60000).toISOString(),
      });
      if (status !== "open") {
        messages.push(
          message(
            `${id}-m2`,
            agent.name,
            "agent",
            "internal_note",
            "Checked the account logs. Looks related to the last release.",
            created + 30 * 60000,
          ),
          message(
            `${id}-m3`,
            agent.name,
            "agent",
            "reply",
            `Hello ${customer[0].split(" ")[0]}, thanks for reaching out. We are looking into this and will update you shortly.`,
            created + 45 * 60000,
          ),
        );
      }
    }
    if (resolved) {
      activity.push({
        _id: `${id}-a3`,
        text: "Status changed to Resolved",
        createdAt: new Date(resolved).toISOString(),
      });
    }

    return {
      _id: id,
      ticketNumber: `TK-${1001 + index}`,
      subject,
      description: `${subject}. The customer reported this through the support form and is waiting for an update.`,
      customerName: customer[0],
      customerEmail: customer[1],
      category,
      priority,
      status,
      assignedTo: agent ? agent._id : null,
      slaDueAt: new Date(created + SLA_HOURS[priority] * HOUR).toISOString(),
      resolvedAt: resolved ? new Date(resolved).toISOString() : null,
      createdAt: new Date(created).toISOString(),
      updatedAt: new Date(resolved ?? created).toISOString(),
      messages,
      activity,
    };
  });
}

export function buildDemoTemplates(): Template[] {
  const updatedAt = new Date().toISOString();
  return [
    {
      _id: "tpl1",
      title: "Acknowledge new ticket",
      category: "General",
      body: "Hi {{customerName}},\n\nThank you for contacting us. We have received your request and a member of our team will get back to you shortly.",
      updatedAt,
    },
    {
      _id: "tpl2",
      title: "Request more information",
      category: "Technical",
      body: "Hi {{customerName}},\n\nTo help us investigate, could you share a screenshot and the steps you took before the issue appeared?",
      updatedAt,
    },
    {
      _id: "tpl3",
      title: "Refund processed",
      category: "Billing",
      body: "Hi {{customerName}},\n\nYour refund has been processed. It can take 5-7 business days to appear on your statement.",
      updatedAt,
    },
    {
      _id: "tpl4",
      title: "Password reset steps",
      category: "Account",
      body: "Hi {{customerName}},\n\nYou can reset your password from the login page by choosing \"Forgot password\". The link is valid for 30 minutes.",
      updatedAt,
    },
  ];
}
