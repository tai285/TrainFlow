"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

/**
 * Keeps one WebSocket open to the API so the bell updates the moment a notification is created. The socket only
 * carries a hint ("something changed"); the data itself is still fetched from the normal REST endpoint, so
 * permissions are checked exactly as before. If the socket cannot connect, the bell's polling still works.
 * Returns whether the socket is currently live, so the caller can poll less often.
 */
export function useNotificationSocket(): boolean {
  const qc = useQueryClient();
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (typeof WebSocket === "undefined") return;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const refresh = () => void qc.invalidateQueries({ queryKey: ["notifications"] });
    const open = () => {
      const scheme = window.location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${scheme}://${window.location.host}/api/v1/ws`);
      ws.onmessage = (e) => {
        let type: unknown;
        try { type = (JSON.parse(String(e.data)) as { type?: unknown }).type; } catch { return; }
        if (type === "ready") { attempt = 0; setLive(true); refresh(); } // catch up on anything missed while offline
        else if (type === "notifications.changed") refresh();
      };
      ws.onclose = () => {
        setLive(false);
        if (stopped) return;
        timer = setTimeout(open, Math.min(30_000, 1000 * 2 ** attempt++)); // back off; never hammer a server that is down
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [qc]);

  return live;
}
