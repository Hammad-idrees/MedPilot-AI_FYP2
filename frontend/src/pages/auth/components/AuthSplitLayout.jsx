import { motion } from "framer-motion";

/* ── Floating medical-themed particles on the left panel ── */
function FloatingParticles() {
  const particles = [
    { x: "12%", y: "18%", size: 6, delay: 0, dur: 7 },
    { x: "85%", y: "22%", size: 4, delay: 1.2, dur: 9 },
    { x: "70%", y: "75%", size: 5, delay: 2.5, dur: 8 },
    { x: "25%", y: "80%", size: 3, delay: 0.8, dur: 10 },
    { x: "50%", y: "10%", size: 4, delay: 3.0, dur: 6 },
    { x: "8%",  y: "55%", size: 5, delay: 1.8, dur: 8 },
    { x: "92%", y: "50%", size: 3, delay: 2.0, dur: 7 },
  ];

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {particles.map((p, i) => (
        <motion.div
          key={i}
          className="absolute rounded-full"
          style={{
            left: p.x,
            top: p.y,
            width: p.size,
            height: p.size,
            background:
              "radial-gradient(circle, rgba(37,99,235,0.35) 0%, rgba(14,165,233,0.1) 100%)",
          }}
          animate={{
            y: [0, -18, 0, 12, 0],
            x: [0, 8, 0, -6, 0],
            opacity: [0.3, 0.7, 0.4, 0.6, 0.3],
            scale: [1, 1.4, 1, 1.2, 1],
          }}
          transition={{
            duration: p.dur,
            delay: p.delay,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        />
      ))}
    </div>
  );
}

export function AuthSplitLayout({ left, right }) {
  return (
    <div className="min-h-screen" style={{ background: "#f8fafc" }}>
      <div className="grid min-h-screen w-full grid-cols-1 lg:grid-cols-[1fr_1.15fr]">
        {/* ─── Left: form side ─── */}
        <div
          className="relative flex items-center justify-center px-5 py-10 md:px-12 lg:px-16"
          style={{
            background:
              "linear-gradient(165deg, #ffffff 0%, #f0f7ff 40%, #f8fafc 100%)",
          }}
        >
          <FloatingParticles />

          {/* Subtle decorative gradient blobs */}
          <div
            className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full opacity-30"
            style={{
              background:
                "radial-gradient(circle, rgba(37,99,235,0.12) 0%, transparent 70%)",
              filter: "blur(40px)",
            }}
          />
          <div
            className="pointer-events-none absolute -bottom-16 -right-16 h-56 w-56 rounded-full opacity-25"
            style={{
              background:
                "radial-gradient(circle, rgba(14,165,233,0.15) 0%, transparent 70%)",
              filter: "blur(40px)",
            }}
          />

          <div className="relative z-10 w-full max-w-md">{left}</div>
        </div>

        {/* ─── Right: visual / hero side ─── */}
        <div className="relative hidden overflow-hidden lg:block">
          {right}
        </div>
      </div>
    </div>
  );
}
