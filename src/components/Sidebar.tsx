import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  Headset,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Ticket,
  Timer,
  UserCog,
  Users,
} from "lucide-react";

import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/tickets", label: "Tickets", icon: Ticket },
  { to: "/customers", label: "Customers", icon: Users },
  { to: "/agents", label: "Agents", icon: UserCog },
  { to: "/sla", label: "SLA Monitoring", icon: Timer },
  { to: "/templates", label: "Response Templates", icon: MessageSquareText },
  { to: "/reports", label: "Reports", icon: BarChart3 },
] as const;

const itemClass =
  "flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors";

export function Logo() {
  return (
    <div className="flex items-center gap-3">
      <div className="bg-gradient-primary flex size-10 shrink-0 items-center justify-center rounded-xl text-primary-foreground shadow-glow">
        <Headset className="size-5" />
      </div>
      <div className="leading-tight">
        <p className="text-lg font-bold">OpsPilot</p>
        <p className="text-xs opacity-70">Support Hub</p>
      </div>
    </div>
  );
}

/** Sidebar contents. Used by the fixed desktop sidebar and the mobile drawer. */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    onNavigate?.();
    navigate({ to: "/login" });
  }

  return (
    <div className="flex h-full flex-col bg-sidebar px-3 py-5 text-sidebar-foreground">
      <div className="px-2 text-sidebar-accent-foreground">
        <Logo />
      </div>

      <nav aria-label="Main" className="mt-8 flex-1 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const active = pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              {...(onNavigate ? { onClick: onNavigate } : {})}
              aria-current={active ? "page" : undefined}
              className={cn(
                itemClass,
                active
                  ? "bg-gradient-primary text-sidebar-primary-foreground shadow-glow"
                  : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              )}
            >
              <item.icon className="size-5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border pt-3">
        <button
          type="button"
          onClick={handleLogout}
          className={cn(itemClass, "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground")}
        >
          <LogOut className="size-5 shrink-0" />
          Logout
        </button>
      </div>
    </div>
  );
}
