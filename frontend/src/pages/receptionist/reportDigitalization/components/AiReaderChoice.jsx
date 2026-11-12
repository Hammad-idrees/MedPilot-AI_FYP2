import { useEffect, useState } from "react";
import { Bot, EyeOff, ScanText, Sparkles } from "lucide-react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { getAiReaderStatus } from "../../../../features/labReports/services/labReportsService";

const OPTIONS = [
  {
    value: "off",
    icon: ScanText,
    title: "OCR only",
    note: "Free. Best for clear printed reports and digital PDFs.",
  },
  {
    value: "text",
    icon: Sparkles,
    title: "OCR + AI text clean-up",
    note: "AI fixes OCR mistakes in the table text (O for 0, lost decimals, split rows). No image is sent. About $0.005.",
  },
  {
    value: "vision",
    icon: Bot,
    title: "OCR + AI second reader",
    note: "AI also reads the report picture and both readings are compared. Best for photos, handwriting and unusual layouts. About $0.02 per page.",
  },
];

/**
 * The receptionist chooses, per scan, whether the AI reads the report too. Hidden options when the server
 * does not offer it (no key, or switched off by an administrator).
 */
export function AiReaderChoice({ value, onChange, disabled }) {
  const { token } = useAuth();
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getAiReaderStatus(token)
      .then((s) => !cancelled && setStatus(s))
      .catch(() => !cancelled && setStatus({ available: false, modes: [] }));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const available = status?.available;
  const options = OPTIONS.filter((o) => o.value === "off" || status?.modes?.includes(o.value));

  return (
    <fieldset className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold text-slate-900">How should this report be read?</legend>
      {options.map(({ value: v, icon: Icon, title, note }) => (
        <label
          key={v}
          className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition ${
            value === v ? "border-violet-300 bg-violet-50/60" : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <input type="radio" name="ai-reader" className="mt-1" checked={value === v} onChange={() => onChange(v)} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <Icon size={15} className={v === "off" ? "text-slate-500" : "text-violet-600"} aria-hidden="true" />
              {title}
            </span>
            <span className="mt-0.5 block text-xs leading-snug text-slate-500">{note}</span>
          </span>
        </label>
      ))}
      {available ? (
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-500">
          <EyeOff size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          The AI only sees the results table. The patient&apos;s name, CNIC, phone, address and doctor are blacked out first, and nothing is sent
          if the table cannot be found.
        </p>
      ) : status ? (
        <p className="text-[11px] text-slate-500">The AI reader is not available on this server.</p>
      ) : null}
    </fieldset>
  );
}
