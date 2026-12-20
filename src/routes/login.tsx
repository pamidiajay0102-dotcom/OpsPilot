import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";

import { FormField, fieldErrors } from "@/components/FormField";
import { Logo } from "@/components/Sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { isDemoMode } from "@/services/api";

export const Route = createFileRoute("/login")({
  head: () => pageHead("Sign in", "Sign in to the OpsPilot support dashboard."),
  component: LoginPage,
});

const loginSchema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

function LoginPage() {
  const { user, ready, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Already signed in: go straight to the dashboard.
  useEffect(() => {
    if (ready && user) navigate({ to: "/dashboard" });
  }, [ready, user, navigate]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = loginSchema.safeParse({ email, password });
    if (!result.success) {
      setErrors(fieldErrors(result.error.issues));
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await login(result.data.email, result.data.password);
    } catch (error) {
      setErrors({ form: errorMessage(error) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 text-sidebar-accent-foreground lg:flex">
        <div className="bg-gradient-primary absolute -right-32 -top-32 size-96 rounded-full opacity-30 blur-3xl" />
        <Logo />
        <div className="relative max-w-md">
          <h2 className="text-4xl font-extrabold leading-tight tracking-tight">
            Every customer request, tracked and resolved on time.
          </h2>
          <p className="mt-4 text-sidebar-foreground">
            Manage tickets, watch SLA deadlines and keep your support team in sync from one
            dashboard.
          </p>
        </div>
        <p className="text-xs text-sidebar-foreground">OpsPilot Support Hub</p>
      </aside>

      <main className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
          <p className="mt-1 text-sm text-muted-foreground">Sign in to your support workspace.</p>

          <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
            <FormField id="email" label="Email" error={errors["email"]}>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </FormField>

            <FormField id="password" label="Password" error={errors["password"]}>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  className="pr-10"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </FormField>

            {errors["form"] ? (
              <p role="alert" className="rounded-lg bg-critical/10 px-3 py-2 text-sm text-critical">
                {errors["form"]}
              </p>
            ) : null}

            <Button type="submit" variant="premium" className="h-11 w-full" disabled={submitting}>
              {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
              Login
            </Button>
          </form>

          {isDemoMode ? (
            <p className="mt-6 rounded-lg bg-warning/15 px-3 py-2 text-xs text-warning">
              Demo mode: no backend is connected. Any email and a password of 6 or more characters
              will sign you in.
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
