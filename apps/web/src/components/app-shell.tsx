"use client";

import {
  BarChart3, BookOpen, Building2, CalendarDays, CheckSquare, ClipboardList, GraduationCap,
  FileText, LayoutDashboard, Braces, KeyRound, LogOut, Menu, Moon, Receipt, Settings, Sun, UserCheck, Users,
  Award, MessageCircleQuestion, Sparkles, Activity, type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { NotificationsBell } from "@/features/notifications/notifications-bell";
import { ChangePasswordDialog } from "@/features/users/change-password-dialog";
import { api } from "@/lib/api-client";
import { visibleNav, type NavIcon, type NavItem } from "@/lib/nav";
import { UserProvider, type CurrentUser } from "@/lib/user-context";
import { cn } from "@/lib/utils";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard, companies: Building2, participants: Users, courses: BookOpen,
  trainers: GraduationCap, sessions: CalendarDays, enrolments: ClipboardList, requests: FileText, assistant: MessageCircleQuestion, ai: Sparkles, approvals: CheckSquare,
  attendance: UserCheck, certificates: Award, finance: Receipt, reports: BarChart3, activity: Activity, settings: Settings,
};

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin", ADMIN: "Administrator", OPERATIONS: "Operations Staff",
  MANAGER: "Manager", FINANCE: "Finance Staff", TRAINER: "Trainer",
};

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        if (!item.ready) {
          return (
            <span
              key={item.href}
              aria-disabled="true"
              className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground/60"
            >
              <Icon className="size-4" />
              <span className="flex-1">{item.label}</span>
              <span className="rounded bg-muted px-1.5 text-[10px] uppercase tracking-wide">soon</span>
            </span>
          );
        }
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent",
              active && "bg-accent text-accent-foreground",
            )}
          >
            <Icon className="size-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function Crumbs() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(s);
  const SPECIAL: Record<string, string> = { "ai-inbox": "AI inbox", settings: "Users", "api-docs": "API reference" };
  const label = (s: string) => (isId(s) ? "Details" : (SPECIAL[s] ?? s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ")));
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {segments.map((seg, i) => {
          const href = "/" + segments.slice(0, i + 1).join("/");
          const last = i === segments.length - 1;
          return (
            <Fragment key={href}>
              {i > 0 && <BreadcrumbSeparator />}
              <BreadcrumbItem>
                {last ? <BreadcrumbPage>{label(seg)}</BreadcrumbPage> : <BreadcrumbLink asChild><Link href={href}>{label(seg)}</Link></BreadcrumbLink>}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function AppShell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const items = visibleNav(user.permissions);

  async function signOut() {
    try {
      await api("/auth/logout", { method: "POST" }); // deletes the server-side session
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  const brand = <div className="px-3 pb-4 text-lg font-semibold tracking-tight">TrainFlow</div>;

  return (
    <UserProvider value={user}>
      <div className="flex min-h-screen flex-1">
        <aside className="hidden w-60 shrink-0 flex-col border-r bg-sidebar p-3 pt-4 text-sidebar-foreground md:flex">
          {brand}
          <NavList items={items} />
        </aside>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-64 p-3 pt-4">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            {brand}
            <NavList items={items} onNavigate={() => setMenuOpen(false)} />
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b bg-background px-4 py-2.5">
            <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
              <Menu className="size-5" />
            </Button>
            <div className="min-w-0 flex-1"><Crumbs /></div>
            <NotificationsBell />
            <Button
              variant="ghost" size="icon" aria-label="Toggle theme"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            >
              <Sun className="size-4 dark:hidden" />
              <Moon className="hidden size-4 dark:block" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-auto gap-2 px-2 py-1" aria-label="Account menu">
                  <Avatar className="size-8"><AvatarFallback>{initials(user.fullName)}</AvatarFallback></Avatar>
                  <span className="hidden text-left leading-tight sm:block">
                    <span className="block text-sm font-medium">{user.fullName}</span>
                    <span className="block text-xs text-muted-foreground">{ROLE_LABELS[user.role] ?? user.role}</span>
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="text-sm font-medium">{user.fullName}</div>
                  <div className="truncate text-xs text-muted-foreground">{user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => router.push("/api-docs")}><Braces className="size-4" /> API reference</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setPwOpen(true)}><KeyRound className="size-4" /> Change password</DropdownMenuItem>
                <DropdownMenuItem onSelect={signOut}><LogOut className="size-4" /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </header>
          <main className="flex-1 p-4 sm:p-6">{children}</main>
          <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
        </div>
      </div>
    </UserProvider>
  );
}
