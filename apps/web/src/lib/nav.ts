// Sidebar items. `permission` decides who SEES the link. This is convenience only:
// the API enforces the same permissions, so hiding a link is never the security.
export type NavIcon =
  | "dashboard" | "companies" | "participants" | "courses" | "trainers" | "sessions"
  | "enrolments" | "approvals" | "attendance" | "finance" | "reports" | "settings";

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
  permission?: string;
  ready: boolean; // false = module screen not built yet, shown disabled
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: "dashboard", permission: "dashboard:read", ready: true },
  { label: "Companies", href: "/companies", icon: "companies", permission: "company:read", ready: true },
  { label: "Participants", href: "/participants", icon: "participants", permission: "participant:read", ready: false },
  { label: "Courses", href: "/courses", icon: "courses", permission: "course:read", ready: false },
  { label: "Trainers", href: "/trainers", icon: "trainers", permission: "trainer:read", ready: false },
  { label: "Training Sessions", href: "/sessions", icon: "sessions", permission: "session:read", ready: false },
  { label: "Enrolments", href: "/enrolments", icon: "enrolments", permission: "enrolment:read", ready: false },
  { label: "Approvals", href: "/approvals", icon: "approvals", permission: "approval:read", ready: false },
  { label: "Attendance", href: "/attendance", icon: "attendance", permission: "attendance:read", ready: false },
  { label: "Finance", href: "/finance", icon: "finance", permission: "invoice:read", ready: false },
  { label: "Reports", href: "/reports", icon: "reports", permission: "report:operations", ready: false },
  { label: "Settings", href: "/settings", icon: "settings", permission: "user:manage", ready: false },
];

export function visibleNav(permissions: string[]): NavItem[] {
  return NAV_ITEMS.filter((i) => !i.permission || permissions.includes(i.permission));
}
