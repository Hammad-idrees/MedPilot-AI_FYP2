import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Copy,
  Check,
  ChevronDown,
  Activity,
  Stethoscope,
  AlertTriangle,
  Search,
  FileText,
} from "lucide-react";

/* ── Inline bold renderer ────────────────────────────────────────────────── */
function InlineMd({ text }) {
  if (!text) return null;
  // Clean up any triple stars first to avoid regex confusion
  const cleanedText = text.replace(/\*\*\*/g, "**");
  // Split on bold (**text**) or italic (*text*)
  const parts = cleanedText.split(/(\*\*.*?\*\*|\*.*?\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**") && p.length > 4) {
          return (
            <strong
              key={i}
              className="font-bold text-slate-900 bg-blue-50 px-1.5 py-0.5 rounded-md border border-blue-100"
            >
              {p.slice(2, -2).replace(/\*/g, "")}
            </strong>
          );
        }
        if (p.startsWith("*") && p.endsWith("*") && p.length > 2) {
          return (
            <span key={i} className="font-semibold text-slate-800">
              {p.slice(1, -1).replace(/\*/g, "")}
            </span>
          );
        }
        // Strip any remaining stray stars from plain text
        return p.replace(/\*/g, "");
      })}
    </>
  );
}

/* ── Parse markdown string → [{title, bullets[], paras[]}] ──────────────── */
function parseToSections(text) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const sections = [];
  let current = null;

  for (const line of lines) {
    const heading =
      line.match(/^[*]{1,2}(.+?)[*]{1,2}:?\s*$/) ??
      line.match(/^#{1,3}\s+(.+)$/);

    if (heading) {
      current = {
        title: heading[1].replace(/[*#:]+/g, "").trim(),
        bullets: [],
        paras: [],
      };
      sections.push(current);
      continue;
    }

    const bullet = line.match(/^[*\-\u2022]\s+(.+)/);
    if (bullet) {
      if (!current) {
        current = { title: "Findings", bullets: [], paras: [] };
        sections.push(current);
      }
      current.bullets.push(bullet[1]);
      continue;
    }

    if (!current) {
      current = { title: "Overview", bullets: [], paras: [] };
      sections.push(current);
    }
    current.paras.push(line);
  }

  return sections.filter((s) => s.bullets.length > 0 || s.paras.length > 0);
}

/* ── Individual finding row ──────────────────────────────────────────────── */
function FindingRow({ text, index }) {
  const [open, setOpen] = useState(false);

  const sepIdx = text.search(/[:\u2014\u2013]/);
  const hasDetail = sepIdx > 0 && sepIdx < text.length - 2;
  const titleText = hasDetail ? text.slice(0, sepIdx + 1).trim() : text;
  const detail = hasDetail ? text.slice(sepIdx + 1).trim() : "";

  return (
    <div className="rounded-xl border border-slate-200/60 bg-white shadow-sm transition-all hover:shadow-md hover:border-blue-200">
      <button
        type="button"
        onClick={() => hasDetail && setOpen((v) => !v)}
        className={`flex w-full items-start gap-3 px-4 py-3 text-left ${hasDetail ? "cursor-pointer" : "cursor-default"}`}
      >
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 border border-blue-100 text-xs font-bold text-blue-600 shadow-sm">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800 leading-snug">
            <InlineMd text={titleText} />
          </p>
          {!open && detail && (
            <p className="mt-1 truncate text-xs font-medium text-slate-500">
              {detail.replace(/\*/g, "").slice(0, 90)}
              {detail.length > 90 ? "…" : ""}
            </p>
          )}
        </div>
        {hasDetail && (
          <ChevronDown
            className={`mt-0.5 h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 ${open ? "rotate-180 text-blue-500" : ""}`}
          />
        )}
      </button>

      {/* Expandable detail */}
      <AnimatePresence>
        {open && detail && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="border-t border-slate-100 px-4 pb-4 pt-3 pl-14 bg-slate-50/50 rounded-b-xl">
              <p className="text-sm leading-relaxed text-slate-600">
                <InlineMd text={detail} />
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ── Section block ───────────────────────────────────────────────────────── */
function getSectionIcon(title) {
  const t = title.toLowerCase();
  if (/finding|observation|result|lung|pleura|cardiac|hilum|mediastin/i.test(t))
    return <Search className="w-4 h-4 text-white" />;
  if (/diagnos|differentia|cause|etiology/i.test(t))
    return <Stethoscope className="w-4 h-4 text-white" />;
  if (/impression|summary|overview/i.test(t))
    return <Activity className="w-4 h-4 text-white" />;
  if (/alert|critical|warning/i.test(t))
    return <AlertTriangle className="w-4 h-4 text-white" />;
  return <FileText className="w-4 h-4 text-white" />;
}

function SectionBlock({ section, delay }) {
  const [collapsed, setCollapsed] = useState(false);
  const count = section.bullets.length + section.paras.length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: delay * 0.1, duration: 0.4 }}
      className="rounded-2xl border border-blue-100/80 bg-white shadow-sm overflow-hidden"
    >
      {/* Header */}
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-blue-50/50"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 to-blue-500 shadow-sm shadow-blue-200">
            {getSectionIcon(section.title)}
          </div>
          <span className="text-base font-bold text-slate-800 tracking-tight">
            {section.title}
          </span>
          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-600 ring-1 ring-blue-100 shadow-sm">
            {count}
          </span>
        </div>
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200 ${collapsed ? "rotate-180 text-blue-500" : ""}`}
        />
      </button>

      {/* Body */}
      <AnimatePresence>
        {!collapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="border-t border-blue-50 px-4 pb-5 pt-4 space-y-3 bg-white">
              {section.bullets.map((b, i) => (
                <FindingRow key={i} text={b} index={i} />
              ))}
              {section.paras.map((p, i) => (
                <p
                  key={i}
                  className="px-2 text-sm leading-relaxed text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100"
                >
                  <InlineMd text={p} />
                </p>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* ── Main panel ──────────────────────────────────────────────────────────── */
export function AiFindingsPanel({ findings }) {
  const [copied, setCopied] = useState(false);
  if (!findings) return null;

  const sections = parseToSections(findings);
  const totalItems = sections.reduce(
    (n, s) => n + s.bullets.length + s.paras.length,
    0,
  );

  const handleCopy = () => {
    navigator.clipboard.writeText(findings).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
            <p className="text-[11px] font-bold uppercase tracking-widest text-blue-600">
              AI Findings Report
            </p>
          </div>
          <h3 className="mt-1 text-xl font-extrabold text-slate-900 tracking-tight">
            MedGemma Analysis
          </h3>
          <p className="text-xs font-medium text-slate-500 mt-0.5">
            {totalItems} finding{totalItems !== 1 ? "s" : ""} across{" "}
            {sections.length} section{sections.length !== 1 ? "s" : ""}
          </p>
        </div>

        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={handleCopy}
          className={`flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-sm transition-all ${
            copied
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:border-slate-300"
          }`}
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" strokeWidth={2.5} />
              Copied!
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" />
              Copy report
            </>
          )}
        </motion.button>
      </div>

      {/* Sections */}
      {sections.length > 0 ? (
        <div className="flex flex-col gap-4">
          {sections.map((section, i) => (
            <SectionBlock key={i} section={section} delay={i} />
          ))}
        </div>
      ) : (
        /* Fallback: render raw text cleanly */
        <div className="rounded-2xl border border-blue-100 bg-white p-6 shadow-sm">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
            <InlineMd text={findings} />
          </p>
        </div>
      )}

      {/* Disclaimer */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.6 }}
        className="flex items-start gap-3 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50/30 px-5 py-4 shadow-sm"
      >
        <div className="bg-amber-100/80 p-1.5 rounded-lg border border-amber-200/50">
          <AlertTriangle
            className="h-5 w-5 shrink-0 text-amber-600"
            strokeWidth={2.5}
          />
        </div>
        <p className="text-xs leading-relaxed text-amber-900/80 mt-0.5">
          <span className="font-bold text-amber-900">
            Clinical Decision Support Only:{" "}
          </span>
          AI findings are generated for assistive purposes. All results must be
          reviewed and confirmed by a qualified radiologist or treating
          physician before clinical action.
        </p>
      </motion.div>
    </div>
  );
}
