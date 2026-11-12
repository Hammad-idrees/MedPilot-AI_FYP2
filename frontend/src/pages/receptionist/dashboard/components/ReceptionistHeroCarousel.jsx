import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../../components/ui/Button";

const SLIDE_INTERVAL_MS = 3000;

const SLIDES = [
  {
    id: "register",
    headline: "Register patients in one place",
    subtitle:
      "Capture demographics, CNIC, blood group, allergies, and chronic conditions so doctors see a complete record.",
    image:
      "https://plus.unsplash.com/premium_photo-1661963057729-dcfd7a97dde6?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MXx8bWVkaWNhbCUyMHJlY2VwdGlvbnxlbnwwfHwwfHx8MA%3D%3D",
    imageAlt: "Medical professional with patient records",
  },
  {
    id: "assign",
    headline: "Assign patients to the right doctor",
    subtitle:
      "Link each patient to a licensed doctor from your directory so care teams know who is responsible for follow-up.",
    image:
      "https://images.unsplash.com/photo-1606318313647-137d1f3b4d3c?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8M3x8bWVkaWNhbCUyMHJlY2VwdGlvbnxlbnwwfHwwfHx8MA%3D%3D",
    imageAlt: "Healthcare team coordinating care",
  },
  {
    id: "overview",
    headline: "See your front-desk overview at a glance",
    subtitle:
      "Total patients and active doctors on the dashboard help you plan registrations and assignments for the day.",
    image:
      "https://plus.unsplash.com/premium_photo-1682141249206-c0b64fc1857c?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTN8fG1lZGljYWwlMjByZWNlcHRpb258ZW58MHx8MHx8fDA%3D",
    imageAlt: "Medical staff using tablet",
  },
  {
    id: "records",
    headline: "Keep patient records accurate",
    subtitle:
      "When a record must be removed, use the secure delete flow so the system stays aligned with reception workflows.",
    image:
      "https://images.unsplash.com/photo-1629909614456-6b1c5c94cecc?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTl8fG1lZGljYWwlMjByZWNlcHRpb258ZW58MHx8MHx8fDA%3D",
    imageAlt: "Doctor reviewing information",
  },
];

export function ReceptionistHeroCarousel({ onRefresh, isRefreshing }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const fillRef = useRef(null);
  const rafRef = useRef(null);
  const startRef = useRef(null);

  const slides = useMemo(() => SLIDES, []);

  const goTo = useCallback(
    (i) => {
      setIndex(((i % slides.length) + slides.length) % slides.length);
    },
    [slides.length],
  );

  // Progress bar via DOM ref — no setState in rAF
  useEffect(() => {
    const fill = fillRef.current;
    if (paused || !fill) return undefined;

    fill.style.width = "0%";
    startRef.current = performance.now();

    const tick = (now) => {
      if (!startRef.current) return;
      const pct = Math.min((now - startRef.current) / SLIDE_INTERVAL_MS, 1);
      fill.style.width = `${pct * 100}%`;
      if (pct < 1) rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      fill.style.width = "0%";
    };
  }, [index, paused]);

  // Auto-advance
  useEffect(() => {
    if (paused) return undefined;
    const id = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [paused, slides.length]);

  return (
    <div
      className="overflow-hidden rounded-2xl shadow-lg ring-1 ring-black/5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative bg-gradient-to-br from-blue-900 via-blue-600 to-blue-700">
        {/* Refresh button */}
        {onRefresh ? (
          <div className="absolute right-3 top-3 z-30 md:right-4 md:top-4">
            <Button
              type="button"
              variant="secondary"
              className="border border-white/30 bg-white/15 text-white shadow-sm backdrop-blur-sm hover:bg-white/25"
              onClick={onRefresh}
              disabled={isRefreshing}
            >
              {isRefreshing ? "Refreshing…" : "Refresh stats"}
            </Button>
          </div>
        ) : null}

        <div className="grid min-h-[240px] grid-cols-1 md:grid-cols-2">
          {/* Left: copy + dots */}
          <div className="relative min-h-[240px]">
            {slides.map((slide, i) => (
              <div
                key={slide.id}
                className={[
                  "absolute inset-0 flex flex-col justify-center px-7 pb-14 pt-7 transition-opacity duration-500 ease-out md:px-9 md:pb-12 md:pt-9",
                  onRefresh ? "pt-14 md:pt-14" : "",
                  i === index
                    ? "z-10 opacity-100"
                    : "z-0 opacity-0 pointer-events-none",
                ].join(" ")}
                aria-hidden={i !== index}
              >
                <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/55">
                  Front desk · MedPilot AI
                </p>
                <h2 className="max-w-xs text-[22px] font-semibold leading-snug tracking-tight text-white md:text-[24px]">
                  {slide.headline}
                </h2>
                <p className="mt-3 max-w-sm text-[13px] leading-[1.65] text-white/80">
                  {slide.subtitle}
                </p>
              </div>
            ))}

            {/* Dot indicators */}
            <div className="absolute bottom-5 left-7 z-20 flex items-center gap-2 md:left-9">
              {slides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Slide ${i + 1} of ${slides.length}`}
                  aria-current={i === index}
                  onClick={() => goTo(i)}
                  className={[
                    "h-[7px] rounded-full transition-all duration-300 ease-out",
                    i === index
                      ? "w-7 bg-white"
                      : "w-[7px] bg-white/35 hover:bg-white/55",
                  ].join(" ")}
                />
              ))}
            </div>
          </div>

          {/* Right: image */}
          <div className="relative min-h-[200px] overflow-hidden md:min-h-[240px]">
            {slides.map((slide, i) => (
              <div
                key={slide.id}
                className={[
                  "absolute inset-0 transition-opacity duration-500 ease-out",
                  i === index ? "z-10 opacity-100" : "z-0 opacity-0",
                ].join(" ")}
              >
                <img
                  src={slide.image}
                  alt={slide.imageAlt}
                  className="absolute left-0 top-0 h-[125%] w-full object-cover object-top"
                  loading={i === 0 ? "eager" : "lazy"}
                />
                {/* Reduced overlay — fades from left edge only, clears quickly */}
                <div
                  className="absolute inset-0 bg-gradient-to-r from-blue-900/80 via-blue-600/15 to-transparent"
                  aria-hidden="true"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Progress bar */}
        <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-white/10">
          <div
            ref={fillRef}
            className="h-full bg-white/40"
            style={{ width: "0%" }}
          />
        </div>
      </div>
    </div>
  );
}
