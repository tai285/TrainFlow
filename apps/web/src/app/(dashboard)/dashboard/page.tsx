import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Dashboard · TrainFlow" };

// Which widgets each role sees. Real numbers arrive with the dashboard API module;
// for now the shell proves that the page changes by role.
const WIDGETS: { title: string; permission: string }[] = [
  { title: "Upcoming sessions", permission: "session:read" },
  { title: "Pending approvals", permission: "approval:read" },
  { title: "Outstanding payments", permission: "invoice:read" },
  { title: "Attendance to record", permission: "attendance:write" },
];

export default async function DashboardPage() {
  const user = (await getCurrentUser())!; // layout already guarantees a user
  const widgets = WIDGETS.filter((w) => user.permissions.includes(w.permission));

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.fullName}</h1>
      <p className="mt-1 text-sm text-slate-500">Signed in as {user.role.toLowerCase()}.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {widgets.map((w) => (
          <section
            key={w.title}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-medium text-slate-500">{w.title}</h2>
            <p className="mt-3 text-sm text-slate-400">Data arrives in a later phase.</p>
          </section>
        ))}
      </div>
    </div>
  );
}
