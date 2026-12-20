import { Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { z } from "zod";

import { FormField, fieldErrors } from "@/components/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PRIORITY_LABELS } from "@/lib/format";
import { CATEGORIES, PRIORITIES } from "@/types";
import type { Priority, Ticket, TicketInput, User } from "@/types";

const UNASSIGNED = "none";

export const ticketSchema = z.object({
  customerName: z.string().trim().min(1, "Customer name is required").max(100),
  customerEmail: z.string().trim().email("Enter a valid email address").max(255),
  subject: z.string().trim().min(3, "Subject must be at least 3 characters").max(150),
  description: z.string().trim().min(10, "Description must be at least 10 characters").max(2000),
  category: z.string().min(1, "Choose a category"),
  priority: z.enum(["low", "medium", "high", "critical"]),
  assignedTo: z.string().nullable(),
});

interface TicketFormProps {
  /** Pass a ticket to edit it; leave out to create a new one. */
  ticket?: Ticket;
  users: User[];
  submitting: boolean;
  onSubmit: (input: TicketInput) => void;
  onCancel: () => void;
}

export function TicketForm({ ticket, users, submitting, onSubmit, onCancel }: TicketFormProps) {
  const [values, setValues] = useState<TicketInput>({
    customerName: ticket?.customerName ?? "",
    customerEmail: ticket?.customerEmail ?? "",
    subject: ticket?.subject ?? "",
    description: ticket?.description ?? "",
    category: ticket?.category ?? "",
    priority: ticket?.priority ?? "medium",
    assignedTo: ticket?.assignedTo ?? null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  function set<K extends keyof TicketInput>(key: K, value: TicketInput[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = ticketSchema.safeParse(values);
    if (!result.success) {
      setErrors(fieldErrors(result.error.issues));
      return;
    }
    setErrors({});
    onSubmit(result.data);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="customerName" label="Customer Name" error={errors["customerName"]}>
          <Input
            id="customerName"
            value={values.customerName}
            onChange={(e) => set("customerName", e.target.value)}
            maxLength={100}
          />
        </FormField>
        <FormField id="customerEmail" label="Customer Email" error={errors["customerEmail"]}>
          <Input
            id="customerEmail"
            type="email"
            value={values.customerEmail}
            onChange={(e) => set("customerEmail", e.target.value)}
            maxLength={255}
          />
        </FormField>
      </div>

      <FormField id="subject" label="Subject" error={errors["subject"]}>
        <Input
          id="subject"
          value={values.subject}
          onChange={(e) => set("subject", e.target.value)}
          maxLength={150}
        />
      </FormField>

      <FormField id="description" label="Description" error={errors["description"]}>
        <Textarea
          id="description"
          rows={5}
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
          maxLength={2000}
        />
      </FormField>

      <div className="grid gap-5 sm:grid-cols-3">
        <FormField id="category" label="Category" error={errors["category"]}>
          <Select value={values.category} onValueChange={(value) => set("category", value)}>
            <SelectTrigger id="category">
              <SelectValue placeholder="Select category" />
            </SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((category) => (
                <SelectItem key={category} value={category}>
                  {category}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>

        <FormField id="priority" label="Priority" error={errors["priority"]}>
          <Select
            value={values.priority}
            onValueChange={(value) => set("priority", value as Priority)}
          >
            <SelectTrigger id="priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((priority) => (
                <SelectItem key={priority} value={priority}>
                  {PRIORITY_LABELS[priority]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>

        <FormField id="assignedTo" label="Assigned Agent" error={errors["assignedTo"]}>
          <Select
            value={values.assignedTo ?? UNASSIGNED}
            onValueChange={(value) => set("assignedTo", value === UNASSIGNED ? null : value)}
          >
            <SelectTrigger id="assignedTo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
              {users
                .filter((user) => user.isActive)
                .map((user) => (
                  <SelectItem key={user._id} value={user._id}>
                    {user.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="premium" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
          {ticket ? "Save Changes" : "Create Ticket"}
        </Button>
      </div>
    </form>
  );
}
