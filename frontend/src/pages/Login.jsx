import React, { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { DEMO_LOGIN, isPerfOnly, PERF_ONLY_HOME } from "../utils/auth";
import { BROWSER_MODE, resetLocalData } from "../utils/apiConfig";

export default function Login({ onNavigate, redirectTo = "/", afterSignIn }) {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const signedIn = await login({ email, password });
      // Prefer the page the user originally tried to open, if any.
      let target = redirectTo || "/";
      try {
        const stored = window.sessionStorage.getItem("brand-workspace-redirect");
        if (stored) {
          target = stored;
          window.sessionStorage.removeItem("brand-workspace-redirect");
        }
      } catch {
        // sessionStorage optional.
      }
      // Perf-team-only users have one page (its link filters are kept).
      const perfOnly = isPerfOnly(signedIn);
      onNavigate?.(afterSignIn ? afterSignIn(target, perfOnly) : perfOnly ? PERF_ONLY_HOME : target);
    } catch (err) {
      setError(err?.message || "Unable to sign in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 font-sans text-ink-800">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">
            BW
          </div>
          <h1 className="text-xl font-bold tracking-[-0.3px] text-slate-800">Brand Workspace</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to continue</p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          {error ? (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </div>
          ) : null}

          <label className="mb-4 block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">
              Email
            </span>
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@yesmadam.com"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
            />
          </label>

          <label className="mb-5 block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">
              Password
            </span>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 pr-16 text-sm text-slate-800 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute inset-y-0 right-2 my-auto h-7 rounded-md px-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-100"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Signing in…" : "Sign in"}
          </button>

          {/* Browser (demo) mode only: on the live site this would show the admin password to everyone. */}
          {BROWSER_MODE && (
            <p className="mt-4 text-center text-xs text-slate-400">
              Demo login — {DEMO_LOGIN.email} / {DEMO_LOGIN.password}
            </p>
          )}

          {BROWSER_MODE && (
            <p className="mt-2 text-center text-xs text-slate-400">
              Demo mode: data is saved in this browser only.{" "}
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm("Delete all changes saved in this browser and go back to the sample data?")) return;
                  await resetLocalData();
                  window.location.reload();
                }}
                className="font-medium text-slate-500 underline hover:text-slate-700"
              >
                Reset demo data
              </button>
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
