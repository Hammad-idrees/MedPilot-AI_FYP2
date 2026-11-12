import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { User, Phone, Mail, Lock, Shield, Save, KeyRound } from "lucide-react";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { httpRequest, HttpError } from "../../../services/httpClient";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";
import { Alert } from "../../../components/ui/Alert";

// Reusable Animated Input Component
function AnimatedInput({ id, label, type, value, onChange, icon: Icon, disabled, required, placeholder, hint }) {
  const [focused, setFocused] = useState(false);

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold text-slate-700">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      <div
        className={`relative flex items-center overflow-hidden rounded-xl border transition-all duration-300 ${
          disabled
            ? "bg-slate-100 opacity-70 cursor-not-allowed border-slate-200"
            : focused
              ? "bg-white border-blue-500 ring-4 ring-blue-500/10"
              : "bg-slate-50/80 border-slate-200 hover:border-slate-300"
        }`}
      >
        <div className={`pl-3.5 pr-2 transition-colors duration-300 ${focused ? "text-blue-500" : "text-slate-500"}`}>
          <Icon size={18} />
        </div>
        <input
          id={id}
          type={type}
          value={value}
          onChange={onChange}
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className="w-full bg-transparent py-2.5 pr-4 text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400 placeholder:font-normal disabled:cursor-not-allowed"
        />
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function DoctorAccountSettingsPage() {
  const { user, token, setUser, logout } = useAuth();
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const userKey = user ? `${user.id}|${user.fullName}|${user.phoneNumber}` : null;
  const [syncedKey, setSyncedKey] = useState(null);
  if (userKey !== syncedKey) {
    setSyncedKey(userKey);
    if (user) {
      setFullName(user.fullName || "");
      setPhoneNumber(user.phoneNumber || "");
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const wantsPassword =
      currentPassword.trim() || newPassword.trim() || confirmPassword.trim();

    if (wantsPassword) {
      if (!currentPassword.trim()) {
        setError("Enter your current password to set a new one.");
        return;
      }
      if (!newPassword.trim()) {
        setError("Enter a new password (at least 8 characters).");
        return;
      }
      if (newPassword.length < 8) {
        setError("New password must be at least 8 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setError("New password and confirmation do not match.");
        return;
      }
    }

    const body = {
      fullName: fullName.trim(),
      phoneNumber: phoneNumber.trim(),
    };
    if (wantsPassword) {
      body.currentPassword = currentPassword;
      body.newPassword = newPassword;
    }

    setSaving(true);
    try {
      const data = await httpRequest("/auth/me", {
        method: "PATCH",
        token,
        body,
      });
      if (data?.user) {
        setUser(data.user);
      }
      setSuccess(data?.message || "Account updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      let msg =
        err instanceof HttpError
          ? err.message || "Update failed"
          : err?.message || "Something went wrong";
      if (err instanceof HttpError && Array.isArray(err.data?.errors) && err.data.errors.length) {
        msg = err.data.errors.map((e) => e.message).join(" ");
      }
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  // Stagger animation variants
  const containerVariants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { staggerChildren: 0.08 }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 15 },
    show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 24 } }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <DoctorTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-3xl px-4 pt-10 md:px-8">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
          className="relative mb-8 overflow-hidden rounded-[2rem] border border-blue-100/50 bg-white p-8 shadow-xs sm:p-10"
        >
          {/* Decorative background blobs */}
          <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-blue-50 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-20 h-64 w-64 rounded-full bg-indigo-50/50 blur-3xl" />
          
          <div className="relative flex flex-col md:flex-row md:items-center gap-6">
            <motion.div 
              initial={{ scale: 0.8, rotate: -10 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 200, damping: 15, delay: 0.1 }}
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/30"
            >
              <Shield size={28} strokeWidth={2.5} />
            </motion.div>
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-blue-600 mb-1">Your Account</p>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 md:text-3xl">Account Settings</h1>
              <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-500">
                Manage your personal information, contact details, and update your security credentials.
              </p>
            </div>
          </div>
        </motion.div>

        <motion.form 
          variants={containerVariants}
          initial="hidden"
          animate="show"
          onSubmit={handleSubmit} 
          className="overflow-hidden rounded-[2rem] border border-slate-200/60 bg-white shadow-xs"
        >
          {/* Header of form */}
          <div className="border-b border-slate-100 bg-slate-50/50 px-8 py-5 sm:px-10">
            <h2 className="text-lg font-bold text-slate-800">Personal Information</h2>
            <p className="text-sm text-slate-500">Details that identify you on the platform.</p>
          </div>

          <div className="space-y-8 p-8 sm:p-10">
            <AnimatePresence mode="wait">
              {error && (
                <motion.div
                  key="error"
                  initial={{ opacity: 0, height: 0, scale: 0.95 }}
                  animate={{ opacity: 1, height: "auto", scale: 1 }}
                  exit={{ opacity: 0, height: 0, scale: 0.95 }}
                  transition={{ duration: 0.3 }}
                >
                  <Alert tone="error" title="Could not save changes">{error}</Alert>
                </motion.div>
              )}
              {success && (
                <motion.div
                  key="success"
                  initial={{ opacity: 0, height: 0, scale: 0.95 }}
                  animate={{ opacity: 1, height: "auto", scale: 1 }}
                  exit={{ opacity: 0, height: 0, scale: 0.95 }}
                  transition={{ duration: 0.3 }}
                >
                  <Alert tone="success" title="Success">{success}</Alert>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.div variants={itemVariants} className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <AnimatedInput
                id="acct-fullName"
                label="Full Name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                icon={User}
                required
              />
              <AnimatedInput
                id="acct-phone"
                label="Phone Number"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                icon={Phone}
                required
              />
            </motion.div>

            <motion.div variants={itemVariants}>
              <AnimatedInput
                id="acct-email"
                label="Email Address"
                type="email"
                value={user?.email || ""}
                onChange={() => {}}
                icon={Mail}
                disabled
                hint="Email cannot be changed here. Contact your administrator if needed."
              />
            </motion.div>

            <motion.div variants={itemVariants} className="pt-6">
              <div className="mb-6 flex items-center gap-2 border-b border-slate-100 pb-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                  <KeyRound size={18} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-800">Security & Password</h2>
                  <p className="text-xs text-slate-500">Leave these fields blank if you don't want to change your password.</p>
                </div>
              </div>

              <div className="space-y-6">
                <AnimatedInput
                  id="acct-current-pw"
                  label="Current Password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  icon={Lock}
                  placeholder="••••••••"
                />
                
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <AnimatedInput
                    id="acct-new-pw"
                    label="New Password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    icon={Lock}
                    placeholder="••••••••"
                  />
                  <AnimatedInput
                    id="acct-confirm-pw"
                    label="Confirm New Password"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    icon={Lock}
                    placeholder="••••••••"
                  />
                </div>
              </div>
            </motion.div>
          </div>

          <motion.div 
            variants={itemVariants}
            className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-8 py-5 sm:px-10"
          >
            <p className="text-xs font-medium text-slate-500">
              Last updated: {user?.updatedAt ? new Date(user.updatedAt).toLocaleDateString() : "Recently"}
            </p>
            <motion.button
              type="submit"
              disabled={saving}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              className="group relative flex items-center gap-2 overflow-hidden rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-500/20 transition-all hover:bg-blue-700 disabled:pointer-events-none disabled:opacity-70"
            >
              {saving ? (
                <>
                  <motion.svg
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.25" />
                    <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </motion.svg>
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save size={16} className="transition-transform group-hover:-translate-y-0.5" />
                  <span>Save Changes</span>
                </>
              )}
            </motion.button>
          </motion.div>
        </motion.form>
      </main>
    </div>
  );
}
