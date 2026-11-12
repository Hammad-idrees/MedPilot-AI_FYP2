import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

function createActivitySeries(stats) {
  const totalPatients = Number(stats?.totalPatients || 0);
  const totalDoctors = Number(stats?.totalDoctors || 0);
  const totalReceptionists = Number(stats?.totalReceptionists || 0);

  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  return days.map((day, i) => {
    const activeUsers = Math.max(
      1,
      Math.round((totalDoctors + totalReceptionists) * (0.64 + i * 0.05)),
    );
    const recordsHandled = Math.max(
      2,
      Math.round(totalPatients * (0.06 + i * 0.02)),
    );

    return { day, activeUsers, recordsHandled };
  });
}

function createRoleMix(stats) {
  return [
    { name: "Doctors", value: Number(stats?.totalDoctors || 0), color: "#2563EB" },
    {
      name: "Receptionists",
      value: Number(stats?.totalReceptionists || 0),
      color: "#0EA5E9",
    },
  ].filter((entry) => entry.value > 0);
}

export function AdminActivityCharts({ stats }) {
  const activityData = createActivitySeries(stats);
  const roleMixData = createRoleMix(stats);

  return (
    <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm xl:col-span-2">
        <h3 className="text-sm font-semibold text-(--text)">
          Weekly platform activity
        </h3>
        <p className="mt-1 text-xs text-(--muted)">
          Active users and patient-record interactions.
        </p>
        <div className="mt-4 h-56 sm:h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={activityData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="day" stroke="#64748b" fontSize={12} />
              <YAxis stroke="#64748b" fontSize={12} width={28} />
              <Tooltip
                contentStyle={{
                  borderRadius: 12,
                  border: "1px solid #dbeafe",
                  boxShadow: "0 6px 20px rgba(15,23,42,0.08)",
                }}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="activeUsers"
                stroke="#2563EB"
                strokeWidth={3}
                dot={{ r: 3 }}
                name="Active users"
              />
              <Line
                type="monotone"
                dataKey="recordsHandled"
                stroke="#0EA5E9"
                strokeWidth={3}
                dot={{ r: 3 }}
                name="Records handled"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-(--text)">Role distribution</h3>
        <p className="mt-1 text-xs text-(--muted)">
          Current split across care operations roles.
        </p>
        <div className="mt-4 h-44">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={roleMixData}
                dataKey="value"
                nameKey="name"
                innerRadius={45}
                outerRadius={70}
                paddingAngle={3}
              >
                {roleMixData.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 space-y-1 text-xs text-slate-600">
          {roleMixData.map((entry) => (
            <div key={entry.name} className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                {entry.name}
              </div>
              <span className="font-semibold">{entry.value}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm xl:col-span-3">
        <h3 className="text-sm font-semibold text-(--text)">Daily workload</h3>
        <p className="mt-1 text-xs text-(--muted)">
          Estimated patient throughput trend across the week.
        </p>
        <div className="mt-4 h-48 sm:h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={activityData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="day" stroke="#64748b" fontSize={12} />
              <YAxis stroke="#64748b" fontSize={12} width={28} />
              <Tooltip />
              <Bar
                dataKey="recordsHandled"
                radius={[8, 8, 0, 0]}
                fill="#2563EB"
                name="Records handled"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
