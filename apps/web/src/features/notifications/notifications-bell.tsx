"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { Paged } from "@/lib/types";
import { useNotificationSocket } from "./use-notification-socket";

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

export function NotificationsBell() {
  const router = useRouter();
  const qc = useQueryClient();
  // New notifications arrive over a WebSocket. Polling stays as the safety net: quick while the socket is down,
  // slow while it is live.
  const live = useNotificationSocket();
  const pollMs = live ? 120_000 : 30_000;
  const count = useQuery({
    queryKey: ["notifications", "count"],
    queryFn: () => api<{ count: number }>("/notifications/unread-count"),
    refetchInterval: pollMs,
  });
  const list = useQuery({
    queryKey: ["notifications", "list"],
    queryFn: () => api<Paged<Notification>>("/notifications", { query: { pageSize: 8 } }),
    refetchInterval: pollMs,
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["notifications"] });
  const read = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "POST" }), onSuccess: refresh });
  const readAll = useMutation({ mutationFn: () => api("/notifications/read-all", { method: "POST" }), onSuccess: refresh });

  const unread = count.data?.count ?? 0;
  const items = list.data?.items ?? [];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell className="size-4" />
          {unread > 0 && (
            <span aria-hidden className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium leading-4 text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[90vw]">
        <DropdownMenuLabel className="flex items-center justify-between font-normal">
          <span className="text-sm font-medium">Notifications</span>
          {unread > 0 && (
            <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => readAll.mutate()}>Mark all read</button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {list.error ? (
          <p role="alert" className="p-3 text-sm text-destructive">Could not load notifications</p>
        ) : items.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">You are all caught up.</p>
        ) : (
          items.map((n) => (
            <DropdownMenuItem
              key={n.id}
              className="flex-col items-start gap-0.5"
              onSelect={() => {
                if (!n.readAt) read.mutate(n.id);
                if (n.link) router.push(n.link);
              }}
            >
              <span className={n.readAt ? "text-sm text-muted-foreground" : "text-sm font-medium"}>
                {!n.readAt && <span className="sr-only">Unread: </span>}{n.title}
              </span>
              {n.body && <span className="text-xs text-muted-foreground">{n.body}</span>}
              <span className="text-xs text-muted-foreground/80">{formatDateTime(n.createdAt)}</span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
