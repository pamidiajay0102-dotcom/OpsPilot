import { PRIORITY_LABELS, STATUS_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Priority, Status } from "@/types";

type Tone = "success" | "info" | "warning" | "critical" | "primary" | "neutral";

const TONES: Record<Tone, string> = {
  success: "bg-success/12 text-success",
  info: "bg-info/12 text-info",
  warning: "bg-warning/15 text-warning",
  critical: "bg-critical/12 text-critical",
  primary: "bg-primary/12 text-primary",
  neutral: "bg-neutral/12 text-neutral",
};

const STATUS_TONES: Record<Status, Tone> = {
  open: "info",
  in_progress: "primary",
  waiting_customer: "warning",
  resolved: "success",
  closed: "neutral",
};

const PRIORITY_TONES: Record<Priority, Tone> = {
  low: "success",
  medium: "info",
  high: "warning",
  critical: "critical",
};

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  return <Pill tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Pill>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <Pill tone={PRIORITY_TONES[priority]}>{PRIORITY_LABELS[priority]}</Pill>;
}
