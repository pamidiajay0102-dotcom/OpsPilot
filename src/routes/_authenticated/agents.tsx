import { useMutation } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Pill } from "@/components/Badges";
import { FormField, fieldErrors } from "@/components/FormField";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, QueryBoundary } from "@/components/States";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useRefreshData, useTickets, useUsers } from "@/hooks/useData";
import { errorMessage, initials, isFinished } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { api } from "@/services/api";

export const Route = createFileRoute("/_authenticated/agents")({
  head: () => pageHead("Agents", "Support agents and their workload."),
  component: AgentsPage,
});

const agentSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.string().trim().email("Enter a valid email address").max(255),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
});

function AgentsPage() {
  const users = useUsers();
  const tickets = useTickets();
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader
        title="Agents"
        subtitle="Your support team and their workload."
        action={
          <Button variant="premium" onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            Add Agent
          </Button>
        }
      />

      <QueryBoundary query={users}>
        {(list) => (
          <div className="surface overflow-hidden">
            {list.length === 0 ? (
              <EmptyState title="No agents yet" text="Add your first support agent." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/60 hover:bg-muted/60">
                    <TableHead>Agent</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead className="text-right">Assigned Tickets</TableHead>
                    <TableHead className="text-right">Resolved Tickets</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((user) => {
                    const assigned = (tickets.data ?? []).filter((t) => t.assignedTo === user._id);
                    return (
                      <TableRow key={user._id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-bold text-primary">
                              {initials(user.name)}
                            </span>
                            <div className="leading-tight">
                              <p className="whitespace-nowrap font-semibold">{user.name}</p>
                              <p className="text-xs capitalize text-muted-foreground">
                                {user.role}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{user.email}</TableCell>
                        <TableCell className="text-right font-semibold">
                          {assigned.length}
                        </TableCell>
                        <TableCell className="text-right text-success">
                          {assigned.filter(isFinished).length}
                        </TableCell>
                        <TableCell>
                          <Pill tone={user.isActive ? "success" : "neutral"}>
                            {user.isActive ? "Active" : "Inactive"}
                          </Pill>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        )}
      </QueryBoundary>

      <AddAgentDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

function AddAgentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const refresh = useRefreshData();

  const create = useMutation({
    mutationFn: api.createUser,
    onSuccess: () => {
      toast.success("Agent added");
      refresh();
      setName("");
      setEmail("");
      setPassword("");
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = agentSchema.safeParse({ name, email, password });
    if (!result.success) {
      setErrors(fieldErrors(result.error.issues));
      return;
    }
    setErrors({});
    create.mutate({ ...result.data, role: "agent" });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Agent</DialogTitle>
          <DialogDescription>Add a new member to your support team.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormField id="agentName" label="Name" error={errors["name"]}>
            <Input id="agentName" value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField id="agentEmail" label="Email" error={errors["email"]}>
            <Input
              id="agentEmail"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>
          <FormField id="agentPassword" label="Temporary Password" error={errors["password"]}>
            <Input
              id="agentPassword"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="premium" disabled={create.isPending}>
              {create.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Add Agent
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
