import { useEffect, useState } from "react";
import { AnimatePresence, motion as Motion } from "framer-motion";

const CAROUSEL_MS = 5000;

const DEFAULT_SLIDES = [
  {
    src: "https://plus.unsplash.com/premium_photo-1681996359725-06262b082c27?w=800&auto=format&fit=crop&q=60",
    alt: "Doctor in clinical setting",
  },
  {
    src: "https://images.unsplash.com/photo-1550831107-1553da8c8464?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTF8fGRvY3RvcnN8ZW58MHx8MHx8fDA%3D",
    alt: "Doctor with patient",
  },
  {
    src: "https://images.unsplash.com/photo-1551601651-2a8555f1a136?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTJ8fGRvY3RvcnN8ZW58MHx8MHx8fDA%3D",
    alt: "Medical professional reviewing care",
  },
  {
    src: "https://plus.unsplash.com/premium_photo-1661281397737-9b5d75b52beb?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8NDF8fGhlYWx0aGNhcmV8ZW58MHx8MHx8fDA%3D",
    alt: "Healthcare consultation",
  },
];

export function DoctorHeroCarousel({
  slides = DEFAULT_SLIDES,
  intervalMs = CAROUSEL_MS,
  className = "",
}) {
  const [slide, setSlide] = useState(0);
  const count = slides.length;

  useEffect(() => {
    if (count <= 1) return undefined;
    const id = window.setInterval(() => {
      setSlide((s) => (s + 1) % count);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [count, intervalMs]);

  const current = slides[slide] ?? slides[0];

  return (
    <div
      className={`relative z-2 flex flex-col items-center ${className}`.trim()}
    >
      <div className="relative h-[min(78vw,320px)] w-[min(78vw,320px)] shrink-0 overflow-hidden rounded-full border-[5px] border-white bg-[#f0f8ff] shadow-[0_8px_32px_rgba(37,99,235,0.16)] sm:h-[min(72vw,360px)] sm:w-[min(72vw,360px)] sm:border-[6px] md:h-[min(65vw,390px)] md:w-[min(65vw,390px)]">
        <AnimatePresence mode="wait" initial={false}>
          <Motion.img
            key={current.src}
            src={current.src}
            alt={current.alt}
            className="absolute inset-0 block h-full w-full object-cover object-top"
            initial={{ opacity: 0, scale: 1.03 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          />
        </AnimatePresence>
      </div>

      {count > 1 ? (
        <div
          className="mt-4 flex gap-2"
          role="tablist"
          aria-label="Doctor image carousel"
        >
          {slides.map((_, i) => (
            <button
              key={`${i}-${slides[i].src}`}
              type="button"
              role="tab"
              aria-selected={i === slide}
              aria-label={`Show slide ${i + 1}`}
              onClick={() => setSlide(i)}
              className="h-2 rounded-full transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              style={{
                width: i === slide ? 28 : 8,
                backgroundColor:
                  i === slide ? "#2563EB" : "rgba(37, 99, 235, 0.35)",
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
