export const ROLE_OPTIONS = [
  { value: "SUPER_ADMIN", label: "Super Admin" },
  { value: "ADMIN", label: "Administrator" },
  { value: "OPERATIONS", label: "Operations Staff" },
  { value: "MANAGER", label: "Manager" },
  { value: "FINANCE", label: "Finance Staff" },
  { value: "TRAINER", label: "Trainer" },
];
export const roleLabel = (r: string) => ROLE_OPTIONS.find((o) => o.value === r)?.label ?? r;

export interface UserRow {
  id: string;
  email: string;
  fullName: string;
  role: string;
  isActive: boolean;
  createdAt: string;
}
