import { useState } from "react";

export function XrayViewer({
  imageUrl,
  heatmapUrl,
  findings,
  showOverlay,
  onToggleOverlay,
}) {
  const [zoom, setZoom] = useState(1);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [viewMode, setViewMode] = useState("original"); // "original" | "heatmap"

  const resetFilters = () => {
    setZoom(1);
    setBrightness(100);
    setContrast(100);
  };

  const activeUrl =
    viewMode === "heatmap" && heatmapUrl
      ? heatmapUrl.startsWith("data:")
        ? heatmapUrl
        : `data:image/png;base64,${heatmapUrl}`
      : imageUrl;

  return (
    <div className="flex flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
        {/* Original / Heatmap toggle — always visible; heatmap disabled when not available */}
        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("original")}
            className={[
              "rounded-md px-3 py-1 text-[11px] font-bold transition-all",
              viewMode === "original"
                ? "bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200"
                : "text-slate-500 hover:text-slate-700",
            ].join(" ")}
          >
            🩻 Original
          </button>
          <button
            type="button"
            disabled={!heatmapUrl}
            onClick={() => heatmapUrl && setViewMode("heatmap")}
            title={
              heatmapUrl
                ? "Switch to heatmap view"
                : "Heatmap not available for this scan"
            }
            className={[
              "rounded-md px-3 py-1 text-[11px] font-bold transition-all",
              !heatmapUrl
                ? "cursor-not-allowed text-slate-300"
                : viewMode === "heatmap"
                  ? "bg-white text-orange-600 shadow-sm ring-1 ring-slate-200"
                  : "text-slate-500 hover:text-slate-700",
            ].join(" ")}
          >
            🔥 Heatmap
            {!heatmapUrl && (
              <span className="ml-1 text-[9px] font-normal">(N/A)</span>
            )}
          </button>
        </div>
        <div className="h-5 w-px bg-slate-200" />

        {/* Box-overlay toggle — only when structured box data is available */}
        {onToggleOverlay && (
          <>
            <button
              type="button"
              onClick={onToggleOverlay}
              className={[
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                showOverlay
                  ? "bg-red-500 text-white shadow-md shadow-red-200"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
              ].join(" ")}
            >
              <svg
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <circle cx="12" cy="12" r="10" strokeWidth={2} />
                <path
                  strokeLinecap="round"
                  strokeWidth={2}
                  d="M12 8v4m0 4h.01"
                />
              </svg>
              {showOverlay ? "Hide overlay" : "Show overlay"}
            </button>
            <div className="h-5 w-px bg-slate-200" />
          </>
        )}

        {/* Zoom */}
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Zoom
          </span>
          <button
            onClick={() =>
              setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))
            }
            className="rounded-md border border-slate-200 px-2 py-0.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            −
          </button>
          <span className="w-10 text-center text-xs font-bold text-slate-700">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
            className="rounded-md border border-slate-200 px-2 py-0.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            +
          </button>
        </div>

        <div className="h-5 w-px bg-slate-200" />

        {/* Brightness */}
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Bright
          </span>
          <input
            type="range"
            min="50"
            max="200"
            value={brightness}
            onChange={(e) => setBrightness(Number(e.target.value))}
            className="h-1 w-20 accent-indigo-500"
          />
        </div>

        {/* Contrast */}
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Contrast
          </span>
          <input
            type="range"
            min="50"
            max="200"
            value={contrast}
            onChange={(e) => setContrast(Number(e.target.value))}
            className="h-1 w-20 accent-indigo-500"
          />
        </div>

        <button
          onClick={resetFilters}
          className="ml-auto rounded-lg border border-slate-200 px-2.5 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-50"
        >
          Reset
        </button>
      </div>

      {/* Viewer canvas */}
      <div
        className="relative overflow-hidden rounded-2xl border border-slate-200 bg-black shadow-inner"
        style={{ minHeight: 420 }}
      >
        <div
          className="flex h-full w-full items-center justify-center overflow-auto p-4"
          style={{ minHeight: 420 }}
        >
          <div
            className="relative inline-block"
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: "center center",
            }}
          >
            <img
              src={activeUrl}
              alt={viewMode === "heatmap" ? "AI heatmap" : "Chest X-ray"}
              draggable={false}
              style={{
                display: "block",
                maxHeight: 520,
                maxWidth: "100%",
                filter: `brightness(${brightness}%) contrast(${contrast}%)`,
                userSelect: "none",
              }}
            />

            {/* Box-coordinate overlay (only for structured findings with box data) */}
            {showOverlay &&
              viewMode === "original" &&
              Array.isArray(findings) &&
              findings.length > 0 && (
                <svg
                  className="pointer-events-none absolute inset-0"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  style={{ width: "100%", height: "100%" }}
                >
                  {findings.map((f, i) =>
                    f.box ? (
                      <g key={i}>
                        <rect
                          x={f.box.x}
                          y={f.box.y}
                          width={f.box.w}
                          height={f.box.h}
                          fill={`${f.color}22`}
                          stroke={f.color}
                          strokeWidth="0.6"
                          rx="1"
                        />
                        <text
                          x={f.box.x + 0.8}
                          y={f.box.y - 0.8}
                          fontSize="2.8"
                          fill={f.color}
                          fontWeight="700"
                        >
                          {i + 1}
                        </text>
                      </g>
                    ) : null,
                  )}
                </svg>
              )}
          </div>
        </div>

        {/* Corner badges */}
        <div className="absolute bottom-3 left-3 rounded-lg border border-white/10 bg-black/60 px-2.5 py-1 text-[10px] font-bold text-white/80 backdrop-blur-sm">
          AI Analysis · MedGemma
        </div>
        {viewMode === "heatmap" && heatmapUrl && (
          <div className="absolute bottom-3 right-3 rounded-lg border border-orange-400/30 bg-orange-500/80 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
            🔥 Heatmap view
          </div>
        )}
      </div>
    </div>
  );
}
