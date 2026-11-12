import { motion as Motion } from "framer-motion";
import { ReactTyped } from "react-typed";
import { Button } from "../../../../components/ui/Button";
import { DoctorHeroCarousel } from "./DoctorHeroCarousel";

const HEADLINE_PHRASES = [
  "your health",
  "your patients",
  "evidence-led care",
  "every visit",
];

const SUBTITLE_STRINGS = [
  "MedPilot AI helps you review assigned patients quickly and stay focused on high quality, evidence-driven care.",
  "Open your assigned list, review details, and keep clinical context ready before each consultation.",
  "Built for doctors: clear patient handoffs from reception, fewer gaps in the record.",
];

export function DoctorHeroSection({ assignedCount, isLoading, onRefresh }) {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-linear-to-br from-blue-100 via-blue-100 to-sky-100 min-h-0 md:min-h-[430px]">
      <div className="grid min-h-0 grid-cols-1 md:grid-cols-2 md:min-h-[430px]">
        {/* Left: Text Content */}
        <div className="relative z-10 flex flex-col justify-center px-5 py-8 sm:px-8 md:px-12 lg:px-14 md:py-10">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">
            Welcome to your dashboard
          </p>
          <h1 className="mb-3.5 max-w-[520px] text-[clamp(1.375rem,4.5vw,2.375rem)] font-extrabold leading-[1.1] tracking-tight text-[#0c1a2e]">
            Take care of
            <br />
            <span className="inline-block min-h-[1.2em] text-[#2563EB]">
              <ReactTyped
                strings={HEADLINE_PHRASES}
                typeSpeed={55}
                backSpeed={40}
                backDelay={1200}
                startDelay={300}
                loop
                shuffle={false}
                smartBackspace
                showCursor
                cursorChar="|"
                className="font-extrabold"
              />
            </span>
          </h1>
          <p className="mb-6 min-h-16 max-w-[520px] text-[13px] leading-relaxed text-[#4a6070] sm:text-[13.5px] md:min-h-15">
            <ReactTyped
              strings={SUBTITLE_STRINGS}
              typeSpeed={8}
              backSpeed={4}
              backDelay={2000}
              startDelay={600}
              loop
              shuffle={false}
              fadeOut
              fadeOutDelay={400}
              showCursor
              cursorChar="_"
              className="typed-subtitle"
            />
          </p>
          <Button
            onClick={onRefresh}
            disabled={isLoading}
            className="w-full rounded-full border-0 bg-[#2563EB] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] sm:w-fit sm:px-7"
          >
            {isLoading ? "Refreshing..." : "Refresh Dashboard"}
          </Button>
        </div>

        {/* Right: Image carousel + decorations */}
        <div className="relative flex min-h-[280px] flex-col items-center justify-center px-3 pb-6 pt-2 sm:min-h-[360px] md:min-h-[430px] md:px-4 md:pb-8 md:pt-4">
          <Motion.div
            className="absolute left-1/2 top-1/2 z-0 hidden h-[200px] w-[200px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-200 sm:block sm:h-[240px] sm:w-[240px] md:h-[280px] md:w-[280px]"
            aria-hidden
            animate={{ scale: [1, 1.04, 1], opacity: [0.85, 1, 0.85] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
          />
          <Motion.div
            className="absolute right-[12px] top-4 z-0 hidden h-16 w-16 rounded-full bg-[#2563EB] opacity-70 sm:block sm:right-[30px] sm:top-5 sm:h-20 sm:w-20"
            aria-hidden
            animate={{ y: [0, -10, 0], rotate: [0, 4, 0] }}
            transition={{
              duration: 3.8,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.2,
            }}
          />
          <Motion.div
            className="absolute bottom-4 left-3 z-0 hidden h-12 w-12 rounded-full bg-[#1E40AF] opacity-50 sm:block sm:bottom-7 sm:left-5 sm:h-14 sm:w-14"
            aria-hidden
            animate={{ y: [0, 8, 0], scale: [1, 1.08, 1] }}
            transition={{
              duration: 4.2,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.5,
            }}
          />
          <Motion.div
            className="absolute bottom-2 right-2 z-0 hidden h-16 w-16 rounded-full bg-sky-300 opacity-50 sm:block sm:bottom-2.5 sm:right-2.5 sm:h-[100px] sm:w-[100px]"
            aria-hidden
            animate={{ scale: [1, 1.12, 1], x: [0, 6, 0] }}
            transition={{
              duration: 4.5,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.1,
            }}
          />
          <Motion.div
            className="absolute left-2 top-[30%] z-1 hidden h-14 w-14 rounded-full bg-[#0EA5E9]/75 shadow-md ring-2 ring-white/40 sm:block md:left-3 md:top-[32%] md:h-[72px] md:w-[72px]"
            aria-hidden
            animate={{
              y: [0, -12, 0],
              scale: [1, 1.18, 1],
              opacity: [0.65, 0.95, 0.65],
            }}
            transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
          />

          <DoctorHeroCarousel />

          <div className="relative z-4 mt-2 flex items-center gap-2 self-center rounded-[14px] bg-white px-3 py-2.5 text-xs text-[#0c1a2e] shadow-[0_4px_16px_rgba(0,0,0,0.10)] sm:mt-0 sm:px-4 sm:py-3 md:absolute md:right-3 md:top-1/2 md:mt-0 md:-translate-y-1/2 md:self-auto">
            <Motion.span
              className="inline-block h-2 w-2 rounded-full bg-green-500"
              animate={{ scale: [1, 1.25, 1], opacity: [1, 0.75, 1] }}
              transition={{ duration: 2, repeat: Infinity }}
            />
            <span>
              <strong>{assignedCount}</strong> patients assigned
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
