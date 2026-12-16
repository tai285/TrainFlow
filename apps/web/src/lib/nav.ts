// Sidebar items. `permission` decides who SEES the link. This is convenience only:
// the API enforces the same permissions, so hiding a link is never the security.
export interface NavItem {
  label: string;
  href: string;
  permission?: string;
  ready: boolean; // false = module not built yet, shown disabled
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", permission: "dashboard:read", ready: true },
  { label: "Companies", href: "/companies", permission: "company:read", ready: false },
  { label: "Participants", href: "/participants", permission: "participant:read", ready: false },
  { label: "Courses", href: "/courses", permission: "course:read", ready: false },
  { label: "Training Sessions", href: "/sessions", permission: "session:read", ready: false },
  { label: "Enrolments", href: "/enrolments", permission: "enrolment:read", ready: false },
  { label: "Approvals", href: "/approvals", permission: "approval:read", ready: false },
  { label: "Attendance", href: "/attendance", permission: "attendance:read", ready: false },
  { label: "Finance", href: "/finance", permission: "invoice:read", ready: false },
  { label: "Reports", href: "/reports", permission: "report:operations", ready: false },
  { label: "Settings", href: "/settings", permission: "user:manage", ready: false },
];

export function visibleNav(permissions: string[]): NavItem[] {
  return NAV_ITEMS.filter((i) => !i.permission || permissions.includes(i.permission));
}
