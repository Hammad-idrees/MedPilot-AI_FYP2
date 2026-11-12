import { motion } from "framer-motion";

export function MedPilotMark() {
  return (
    <div className="relative inline-flex items-center justify-center">
      {/* Outer glow ring */}
      <motion.div
        className="absolute h-16 w-16 rounded-2xl"
        style={{
          background:
            "linear-gradient(135deg, rgba(37,99,235,0.25), rgba(14,165,233,0.15))",
          filter: "blur(8px)",
        }}
        animate={{
          scale: [1, 1.25, 1],
          opacity: [0.6, 0.3, 0.6],
        }}
        transition={{
          duration: 3,
          repeat: Infinity,
          ease: "easeInOut",
        }}
      />

      {/* Main icon container */}
      <motion.div
        className="relative inline-flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg"
        style={{
          background: "linear-gradient(135deg, #2563EB 0%, #0EA5E9 100%)",
          boxShadow: "0 8px 32px rgba(37,99,235,0.35)",
        }}
        initial={{ scale: 0, rotate: -180 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{
          type: "spring",
          stiffness: 200,
          damping: 15,
          delay: 0.2,
        }}
        whileHover={{ scale: 1.08, rotate: 5 }}
      >
        {/* ECG Pulse SVG */}
        <motion.svg
          width="44"
          height="44"
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 0.4 }}
        >
          <motion.path
            d="M2 22 L10 22 L14 8 L18 36 L22 4 L26 32 L30 16 L34 22 L42 22"
            stroke="white"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{
              pathLength: [0, 1, 1, 0],
              opacity: [0, 1, 1, 0],
            }}
            transition={{
              delay: 0.8,
              duration: 1.2,
              ease: "easeInOut",
              times: [0, 0.6, 0.85, 1],
              repeat: Infinity,
              repeatDelay: 0.6,
            }}
          />
        </motion.svg>
      </motion.div>
    </div>
  );
}
