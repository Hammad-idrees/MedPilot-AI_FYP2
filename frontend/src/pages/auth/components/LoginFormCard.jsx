import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Alert } from "../../../components/ui/Alert";
import { useLogin } from "../../../features/auth/hooks/useLogin";
import { getDashboardPathForRole } from "../../../utils/routing";

/* ── helpers ── */
function mapFieldErrors(apiError) {
  const data = apiError?.data;
  if (!data || typeof data !== "object") return {};
  if (!Array.isArray(data.errors)) return {};
  const out = {};
  for (const e of data.errors) {
    if (e?.field && !out[e.field]) out[e.field] = e.message || "Invalid value";
  }
  return out;
}

/* ── Icons ── */
function MailIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 6h16v12H4V6Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="m4 7 8 6 8-6" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 11V8a5 5 0 0 1 10 0v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M6 11h12v10H6V11Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="m1 1 22 22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 20 6v6c0 5-3.5 9.5-8 10-4.5-.5-8-5-8-10V6l8-4Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/* ── Animated input ── */
function IconInput({
  label,
  type = "text",
  value,
  onChange,
  placeholder,
  autoComplete,
  error,
  icon,
  trailing,
  id,
}) {
  const [focused, setFocused] = useState(false);

  return (
    <motion.div
      className="space-y-1.5"
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.4 }}
    >
      <label htmlFor={id} className="text-sm font-medium text-(--text)">
        {label}
      </label>
      <div
        className="flex items-center gap-2 rounded-xl border px-3 py-2.5 transition-all duration-300"
        style={{
          background: focused ? "#f0f7ff" : "#F9FAFB",
          borderColor: error
            ? "var(--error)"
            : focused
              ? "#2563EB"
              : "var(--border)",
          boxShadow: error
            ? "0 0 0 3px rgba(239,68,68,0.15)"
            : focused
              ? "0 0 0 3px rgba(37,99,235,0.12)"
              : "none",
        }}
      >
        <span
          className="transition-colors duration-300"
          style={{ color: focused ? "#2563EB" : "var(--muted)" }}
        >
          {icon}
        </span>
        <input
          id={id}
          className="w-full bg-transparent text-sm text-(--text) outline-none placeholder:text-(--muted)"
          type={type}
          value={value}
          onChange={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          autoComplete={autoComplete}
        />
        {trailing}
      </div>
      <AnimatePresence>
        {error && (
          <motion.div
            className="text-xs text-(--error)"
            initial={{ opacity: 0, y: -4, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={{ opacity: 0, y: -4, height: 0 }}
            transition={{ duration: 0.2 }}
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* ── Main login form ── */
export function LoginFormCard() {
  const { login, isLoading, error, setError } = useLogin();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loginSuccess, setLoginSuccess] = useState(false);

  const fieldErrors = useMemo(() => mapFieldErrors(error), [error]);
  const topError = (error && (error.message || error.data?.message)) || null;

  const onSubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await login({ email, password });
      void rememberMe;
      setLoginSuccess(true);
      setTimeout(() => {
        navigate(getDashboardPathForRole(data?.user?.role), { replace: true });
      }, 600);
    } catch {
      // handled by hook state
    }
  };

  return (
    <motion.div
      className="mt-6 rounded-2xl p-6"
      style={{
        background: "rgba(255, 255, 255, 0.75)",
        border: "1px solid rgba(229, 231, 235, 0.6)",
        backdropFilter: "blur(20px)",
        boxShadow:
          "0 4px 6px -1px rgba(0, 0, 0, 0.04), 0 20px 40px -8px rgba(37, 99, 235, 0.08)",
      }}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.3, ease: "easeOut" }}
    >
      <div className="mb-5">
        <motion.div
          className="text-2xl font-bold text-(--text)"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.4 }}
        >
          Welcome back
        </motion.div>
        <motion.div
          className="mt-1 text-sm text-(--muted)"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.55, duration: 0.4 }}
        >
          Sign in to access your dashboard.
        </motion.div>
      </div>

      {/* Error alert */}
      <AnimatePresence>
        {topError && (
          <motion.div
            className="mb-4"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3 }}
          >
            <Alert tone="error" title="Login failed">
              {topError}
            </Alert>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Success flash */}
      <AnimatePresence>
        {loginSuccess && (
          <motion.div
            className="mb-4 flex items-center gap-2 rounded-xl p-3 text-sm font-medium"
            style={{
              background: "var(--success-bg)",
              border: "1px solid var(--success)",
              color: "var(--success)",
            }}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
            </svg>
            Login successful! Redirecting…
          </motion.div>
        )}
      </AnimatePresence>

      <form className="space-y-4" onSubmit={onSubmit}>
        <IconInput
          id="login-email"
          label="Email address"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (error) setError(null);
          }}
          placeholder="name@clinic.com"
          autoComplete="email"
          error={fieldErrors.email}
          icon={<MailIcon />}
        />

        <IconInput
          id="login-password"
          label="Password"
          type={showPassword ? "text" : "password"}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (error) setError(null);
          }}
          placeholder="••••••••"
          autoComplete="current-password"
          error={fieldErrors.password}
          icon={<LockIcon />}
          trailing={
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword((v) => !v)}
              className="text-(--muted) transition-colors hover:text-(--text)"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          }
        />

        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm text-(--text) cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 rounded border-(--border) text-(--primary) focus:ring-(--primary)"
            />
            Remember me
          </label>
          <button
            type="button"
            className="text-sm font-medium text-(--primary) hover:underline transition-colors"
            onClick={() => alert("Forgot password flow will be added later.")}
          >
            Forgot password?
          </button>
        </div>

        {/* Submit button with animated gradient */}
        <motion.button
          type="submit"
          disabled={isLoading || !email || !password || loginSuccess}
          className="relative w-full overflow-hidden rounded-xl px-4 py-3 text-sm font-semibold text-white transition-all disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none"
          style={{
            background: "linear-gradient(135deg, #2563EB 0%, #0EA5E9 100%)",
            boxShadow: "0 4px 14px rgba(37,99,235,0.3)",
          }}
          whileHover={
            !isLoading && email && password && !loginSuccess
              ? { scale: 1.015, boxShadow: "0 6px 20px rgba(37,99,235,0.4)" }
              : {}
          }
          whileTap={
            !isLoading && email && password && !loginSuccess
              ? { scale: 0.985 }
              : {}
          }
        >
          {/* Shimmer sweep effect */}
          {!isLoading && !loginSuccess && (
            <motion.div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.15) 50%, transparent 100%)",
              }}
              animate={{ x: ["-100%", "200%"] }}
              transition={{ duration: 2.5, repeat: Infinity, repeatDelay: 3, ease: "easeInOut" }}
            />
          )}

          <span className="relative z-10 flex items-center justify-center gap-2">
            {isLoading && (
              <motion.svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                animate={{ rotate: 360 }}
                transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
              >
                <circle cx="12" cy="12" r="10" stroke="white" strokeWidth="3" opacity="0.3" />
                <path d="M12 2a10 10 0 0 1 10 10" stroke="white" strokeWidth="3" strokeLinecap="round" />
              </motion.svg>
            )}
            {isLoading ? "Signing in…" : loginSuccess ? "Success ✓" : "Sign In"}
          </span>
        </motion.button>

        {/* Security badge */}
        <motion.div
          className="flex items-start gap-2 rounded-xl p-3 text-sm text-(--text)"
          style={{
            background: "var(--badge)",
            border: "1px solid rgba(37,99,235,0.08)",
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.8, duration: 0.5 }}
        >
          <span className="mt-0.5 text-(--primary)">
            <ShieldIcon />
          </span>
          <div>
            This is a secure clinical system. All data is encrypted and
            protected.
          </div>
        </motion.div>
      </form>
    </motion.div>
  );
}
