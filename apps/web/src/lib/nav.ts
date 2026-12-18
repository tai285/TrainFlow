// Sidebar items. `permission` decides who SEES the link. This is convenience only:
// the API enforces the same permissions, so hiding a link is never the security.
export type NavIcon =
  | "dashboard" | "companies" | "participants" | "courses" | "trainers" | "sessions"
  | "enrolments" | "requests" | "approvals" | "ai" | "assistant" | "attendance" | "certificates" | "finance" | "reports" | "activity" | "settings";

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
  permission?: string;
  anyPermission?: string[]; // visible when the user holds at least one of these
  ready: boolean; // false = module screen not built yet, shown disabled
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: "dashboard", permission: "dashboard:read", ready: true },
  { label: "Companies", href: "/companies", icon: "companies", permission: "company:read", ready: true },
  { label: "Participants", href: "/participants", icon: "participants", permission: "participant:read", ready: true },
  { label: "Courses", href: "/courses", icon: "courses", permission: "course:read", ready: true },
  { label: "Trainers", href: "/trainers", icon: "trainers", permission: "trainer:read", ready: true },
  { label: "Training Sessions", href: "/sessions", icon: "sessions", permission: "session:read", ready: true },
  { label: "Enrolments", href: "/enrolments", icon: "enrolments", permission: "enrolment:read", ready: true },
  { label: "Requests", href: "/requests", icon: "requests", permission: "request:read", ready: true },
  { label: "Assistant", href: "/assistant", icon: "assistant", permission: "dashboard:read", ready: true },
  { label: "AI inbox", href: "/ai-inbox", icon: "ai", permission: "request:read", ready: true },
  { label: "Approvals", href: "/approvals", icon: "approvals", permission: "approval:read", ready: true },
  { label: "Attendance", href: "/attendance", icon: "attendance", permission: "attendance:read", ready: true },
  { label: "Certificates", href: "/certificates", icon: "certificates", permission: "certificate:read", ready: true },
  { label: "Finance", href: "/finance", icon: "finance", permission: "invoice:read", ready: true },
  { label: "Reports", href: "/reports", icon: "reports", anyPermission: ["report:operations", "report:finance"], ready: true },
  { label: "Activity", href: "/activity", icon: "activity", permission: "activity:read", ready: true },
  { label: "Users", href: "/settings", icon: "settings", permission: "user:manage", ready: true },
];

export function visibleNav(permissions: string[]): NavItem[] {
  return NAV_ITEMS.filter((i) =>
    i.anyPermission ? i.anyPermission.some((p) => permissions.includes(p)) : !i.permission || permissions.includes(i.permission),
  );
}
