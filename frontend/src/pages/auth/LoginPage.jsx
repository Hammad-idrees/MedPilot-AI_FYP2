import { motion } from "framer-motion";
import { AuthSplitLayout } from "./components/AuthSplitLayout";
import { AuthVisualPanel } from "./components/AuthVisualPanel";
import { LoginFormCard } from "./components/LoginFormCard";
import { MedPilotMark } from "./components/MedPilotMark";

export function LoginPage() {
  return (
    <AuthSplitLayout
      left={
        <div>
          {/* Logo + brand block */}
          <motion.div
            className="flex flex-col items-center text-center"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
          >
            <MedPilotMark />

            <motion.div
              className="mt-4 text-3xl font-bold tracking-tight text-(--text)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.3, duration: 0.5 }}
            >
              Med
              <span
                style={{
                  background: "linear-gradient(135deg, #2563EB, #0EA5E9)",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                }}
              >
                Pilot
              </span>{" "}
              AI
            </motion.div>

            <motion.div
              className="mt-2 max-w-sm text-sm leading-relaxed text-(--muted)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.45, duration: 0.5 }}
            >
              A Clinical Decision Support and Diagnostic Assistant System.
            </motion.div>
          </motion.div>

          {/* Form card */}
          <LoginFormCard />

          {/* Footer */}
          <motion.div
            className="mt-6 text-center text-xs text-(--muted)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.9, duration: 0.5 }}
          >
            <div>For System Administrators, Doctors &amp; Receptionists</div>
            <div className="mt-1 text-(--timestamp)">
              © 2026 MedPilot AI. All rights reserved.
            </div>
          </motion.div>
        </div>
      }
      right={<AuthVisualPanel />}
    />
  );
}
