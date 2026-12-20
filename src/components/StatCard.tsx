import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type Tone = "primary" | "info" | "success" | "warning" | "critical" | "neutral";

const ICON_TONES: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  info: "bg-info/12 text-info",
  success: "bg-success/12 text-success",
  warning: "bg-warning/15 text-warning",
  critical: "bg-critical/12 text-critical",
  neutral: "bg-neutral/12 text-neutral",
};

interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: Tone;
  hint?: string;
}

export function StatCard({ label, value, icon: Icon, tone = "primary", hint }: StatCardProps) {
  return (
    <div className="surface flex items-center gap-4 p-4">
      <div
        className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl", ICON_TONES[tone])}
      >
        <Icon className="size-6" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold tracking-tight">{value}</p>
        {hint ? <p className="truncate text-xs text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}
