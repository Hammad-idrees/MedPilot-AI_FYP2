import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

/* ── Animated stat card ── */
function Stat({ value, label, delay }) {
  return (
    <motion.div
      className="rounded-2xl px-4 py-3"
      style={{
        background: "rgba(255,255,255,0.08)",
        border: "1px solid rgba(255,255,255,0.12)",
        backdropFilter: "blur(12px)",
      }}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.8 + delay, duration: 0.5, ease: "easeOut" }}
      whileHover={{
        background: "rgba(255,255,255,0.15)",
        scale: 1.04,
        transition: { duration: 0.2 },
      }}
    >
      <div className="text-lg font-bold text-white">{value}</div>
      <div className="text-xs text-white/70">{label}</div>
    </motion.div>
  );
}

/* ── Floating orbit circles ── */
function FloatingOrbs() {
  const orbs = [
    { w: 180, h: 180, x: "75%", y: "15%", delay: 0, dur: 12 },
    { w: 120, h: 120, x: "20%", y: "60%", delay: 2, dur: 15 },
    { w: 90, h: 90, x: "60%", y: "70%", delay: 4, dur: 10 },
    { w: 60, h: 60, x: "85%", y: "55%", delay: 1, dur: 8 },
  ];

  return (
    <>
      {orbs.map((orb, i) => (
        <motion.div
          key={i}
          className="absolute rounded-full"
          style={{
            width: orb.w,
            height: orb.h,
            left: orb.x,
            top: orb.y,
            background:
              "radial-gradient(circle, rgba(255,255,255,0.06) 0%, transparent 70%)",
            border: "1px solid rgba(255,255,255,0.05)",
          }}
          animate={{
            y: [0, -30, 0, 20, 0],
            x: [0, 15, 0, -10, 0],
            scale: [1, 1.1, 1, 0.95, 1],
          }}
          transition={{
            duration: orb.dur,
            delay: orb.delay,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        />
      ))}
    </>
  );
}

/* ── Slide image with crossfade ── */
function SlideImage({ src, alt, active }) {
  return (
    <motion.img
      src={src}
      alt={alt}
      className="absolute inset-0 h-full w-full object-cover"
      initial={false}
      animate={{ opacity: active ? 1 : 0, scale: active ? 1 : 1.08 }}
      transition={{ duration: 1.2, ease: "easeInOut" }}
      loading="lazy"
    />
  );
}

export function AuthVisualPanel() {
  const slides = useMemo(
    () => [
      {
        id: 1,
        title: "Advanced Healthcare Technology",
        src: "https://images.unsplash.com/photo-1764885517847-79d62138cc58?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtb2Rlcm4lMjBob3NwaXRhbCUyMGhlYWx0aGNhcmUlMjB0ZWNobm9sb2d5fGVufDF8fHx8MTc3MzIyMzM5Nnww&ixlib=rb-4.1.0&q=80&w=1080",
      },
      {
        id: 2,
        title: "Patient-Centered Care",
        src: "https://images.unsplash.com/photo-1631217868264-e5b90bb7e133?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxkb2N0b3IlMjBwYXRpZW50JTIwY29uc3VsdGF0aW9ufGVufDF8fHx8MTc3MzIxNzM5NXww&ixlib=rb-4.1.0&q=80&w=1080",
      },
      {
        id: 3,
        title: "Collaborative Healthcare",
        src: "https://images.unsplash.com/photo-1758653500534-a47f6cd8abb0?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtZWRpY2FsJTIwdGVhbSUyMGhvc3BpdGFsfGVufDF8fHx8MTc3MzIyNTM1Nnww&ixlib=rb-4.1.0&q=80&w=1080",
      },
      {
        id: 4,
        title: "Digital Health Innovation",
        src: "https://images.unsplash.com/photo-1695048441269-41b4d75351c0?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxoZWFsdGhjYXJlJTIwdGVjaG5vbG9neSUyMGRpZ2l0YWx8ZW58MXx8fHwxNzczMjM4ODkyfDA&ixlib=rb-4.1.0&q=80&w=1080",
      },
    ],
    [],
  );

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const t = setInterval(() => {
      setIdx((v) => (v + 1) % slides.length);
    }, 5000);
    return () => clearInterval(t);
  }, [slides.length]);

  const active = slides[idx];

  return (
    <div
      className="absolute inset-0"
      style={{
        background: "linear-gradient(135deg, #0B1B4A 0%, #1E3A8A 50%, #1E40AF 100%)",
      }}
    >
      {/* Background images */}
      <div className="absolute inset-0">
        {slides.map((s, i) => (
          <SlideImage key={s.id} src={s.src} alt={s.title} active={i === idx} />
        ))}
      </div>

      {/* Overlays */}
      <div className="absolute inset-0 bg-black/30" />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(to top, rgba(11,27,74,0.90) 0%, rgba(11,27,74,0.45) 40%, transparent 100%)",
        }}
      />

      {/* Floating orbs */}
      <FloatingOrbs />

      {/* Bottom content */}
      <div className="relative flex h-full flex-col justify-end p-10">
        <motion.div
          className="max-w-lg"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.3, ease: "easeOut" }}
        >
          {/* Animated title that changes with slide */}
          <AnimatePresence mode="wait">
            <motion.div
              key={active.id}
              className="text-2xl font-bold leading-snug text-white"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.5 }}
            >
              {active.title}
            </motion.div>
          </AnimatePresence>

          <motion.div
            className="mt-3 text-sm leading-relaxed text-white/80"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.6, duration: 0.6 }}
          >
            Empowering healthcare professionals with AI-driven insights, safer
            medication checks, and streamlined patient workflows — built on
            secure, explainable recommendations.
          </motion.div>

          {/* Stat cards */}
          <div className="mt-6 grid grid-cols-3 gap-3">
            <Stat value="24/7" label="Support" delay={0} />
            <Stat value="100%" label="Secure" delay={0.12} />
            <Stat value="AI" label="Powered" delay={0.24} />
          </div>

          {/* Slide indicators */}
          <div className="mt-6 flex gap-2">
            {slides.map((s, i) => (
              <motion.button
                key={s.id}
                onClick={() => setIdx(i)}
                className="h-1.5 rounded-full transition-all duration-500"
                animate={{
                  width: i === idx ? 40 : 16,
                  backgroundColor:
                    i === idx ? "rgba(255,255,255,1)" : "rgba(255,255,255,0.3)",
                }}
                whileHover={{
                  backgroundColor: "rgba(255,255,255,0.7)",
                }}
                aria-label={`Slide ${i + 1}`}
              />
            ))}
          </div>
        </motion.div>
      </div>

      {/* Floating top-left label */}
      <div className="pointer-events-none absolute left-8 top-8">
        <motion.div
          className="inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-sm text-white shadow-lg"
          style={{
            background: "rgba(255,255,255,0.08)",
            border: "1px solid rgba(255,255,255,0.12)",
            backdropFilter: "blur(16px)",
          }}
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 1.0, duration: 0.6 }}
        >
          <motion.span
            className="h-2 w-2 rounded-full bg-emerald-400"
            animate={{
              scale: [1, 1.4, 1],
              opacity: [1, 0.6, 1],
            }}
            transition={{ duration: 2, repeat: Infinity }}
          />
          <AnimatePresence mode="wait">
            <motion.span
              key={active.id}
              className="font-medium"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
            >
              {active.title}
            </motion.span>
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
