import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { useUnreadAlertCount } from "../hooks/useUnreadAlertCount";

/** Bell in the doctor's top bar: links to the alerts page and shows how many are unacknowledged. */
export function AlertBell() {
  const count = useUnreadAlertCount();
  const label = count > 0 ? `Alerts, ${count} unread` : "Alerts";

  return (
    <Link
      to="/doctor/alerts"
      aria-label={label}
      className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 hover:text-slate-900"
    >
      <Bell size={18} />
      {count > 0 ? (
        <span className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-bold leading-5 text-white">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}
