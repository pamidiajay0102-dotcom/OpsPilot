import { useMutation } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Pill } from "@/components/Badges";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useRefreshData, useTemplates } from "@/hooks/useData";
import { errorMessage } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { api } from "@/services/api";
import { CATEGORIES } from "@/types";
import type { Template, TemplateInput } from "@/types";

export const Route = createFileRoute("/_authenticated/templates")({
  head: () => pageHead("Response Templates", "Reusable replies for common customer questions."),
  component: TemplatesPage,
});

const templateSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(100),
  category: z.string().min(1, "Choose a category"),
  body: z.string().trim().min(10, "Message must be at least 10 characters").max(2000),
});

function TemplatesPage() {
  const templates = useTemplates();
  const refresh = useRefreshData();
  // null = closed, "new" = creating, a template = editing it
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Template | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteTemplate(id),
    onSuccess: () => {
      toast.success("Template deleted");
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => setToDelete(null),
  });

  return (
    <>
      <PageHeader
        title="Response Templates"
        subtitle="Predefined messages your team can reuse in replies."
        action={
          <Button variant="premium" onClick={() => setEditing("new")}>
            <Plus className="size-4" />
            New Template
          </Button>
        }
      />

      <QueryBoundary query={templates}>
        {(list) =>
          list.length === 0 ? (
            <div className="surface">
              <EmptyState title="No templates yet" text="Create your first response template." />
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {list.map((template) => (
                <article key={template._id} className="surface flex flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate font-bold">{template.title}</h2>
                      <div className="mt-1.5">
                        <Pill tone="primary">{template.category}</Pill>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => setEditing(template)}
                        aria-label={`Edit ${template.title}`}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-critical hover:bg-critical/10 hover:text-critical"
                        onClick={() => setToDelete(template)}
                        aria-label={`Delete ${template.title}`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                  <p className="mt-3 line-clamp-4 whitespace-pre-wrap text-sm text-muted-foreground">
                    {template.body}
                  </p>
                </article>
              ))}
            </div>
          )
        }
      </QueryBoundary>

      {editing ? (
        <TemplateDialog
          template={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <ConfirmationDialog
        open={toDelete !== null}
        title="Delete this template?"
        description={`"${toDelete?.title ?? ""}" will be permanently removed.`}
        onConfirm={() => toDelete && remove.mutate(toDelete._id)}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}

function TemplateDialog({ template, onClose }: { template: Template | null; onClose: () => void }) {
  const [values, setValues] = useState<TemplateInput>({
    title: template?.title ?? "",
    category: template?.category ?? "",
    body: template?.body ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const refresh = useRefreshData();

  const save = useMutation({
    mutationFn: (input: TemplateInput) =>
      template ? api.updateTemplate(template._id, input) : api.createTemplate(input),
    onSuccess: () => {
      toast.success(template ? "Template updated" : "Template created");
      refresh();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = templateSchema.safeParse(values);
    if (!result.success) {
      setErrors(fieldErrors(result.error.issues));
      return;
    }
    setErrors({});
    save.mutate(result.data);
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{template ? "Edit Template" : "New Template"}</DialogTitle>
          <DialogDescription>
            Use {"{{customerName}}"} where the customer's name should appear.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormField id="templateTitle" label="Title" error={errors["title"]}>
            <Input
              id="templateTitle"
              value={values.title}
              onChange={(e) => setValues({ ...values, title: e.target.value })}
              maxLength={100}
            />
          </FormField>
          <FormField id="templateCategory" label="Category" error={errors["category"]}>
            <Select
              value={values.category}
              onValueChange={(category) => setValues({ ...values, category })}
            >
              <SelectTrigger id="templateCategory">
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
          <FormField id="templateBody" label="Message" error={errors["body"]}>
            <Textarea
              id="templateBody"
              rows={6}
              value={values.body}
              onChange={(e) => setValues({ ...values, body: e.target.value })}
              maxLength={2000}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="premium" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {template ? "Save Changes" : "Create Template"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
