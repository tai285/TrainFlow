"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import type { Paged, Participant } from "@/lib/types";

interface EnrolResult {
  confirmed: unknown[];
  waitlisted: unknown[];
}

type Props = {
  onOpenChange: (o: boolean) => void;
  sessionId: string;
  companyId: string | null; // in-house sessions only accept that company's people
  seatsLeft: number;
  alreadyEnrolled: Set<string>;
};

export function EnrolDialog({ open, ...props }: Props & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-lg">{open && <EnrolBody {...props} />}</DialogContent>
    </Dialog>
  );
}

// State lives here so the selection starts empty every time the dialog opens.
function EnrolBody({ onOpenChange, sessionId, companyId, seatsLeft, alreadyEnrolled }: Props) {
  const qc = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [waitlist, setWaitlist] = useState(true);

  const people = useQuery({
    queryKey: ["participants", "enrol", search, companyId],
    queryFn: () => api<Paged<Participant>>("/participants", { query: { search, status: "ACTIVE", companyId, pageSize: 50 } }),
  });
  const candidates = (people.data?.items ?? []).filter((p) => !alreadyEnrolled.has(p.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const enrol = useMutation({
    mutationFn: () => api<EnrolResult>("/enrolments", { method: "POST", body: { sessionId, participantIds: [...selected], waitlistIfFull: waitlist } }),
    onSuccess: (r) => {
      toast.success(`${r.confirmed.length} confirmed${r.waitlisted.length ? `, ${r.waitlisted.length} waitlisted` : ""}`);
      void qc.invalidateQueries({ queryKey: ["session", sessionId] });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      void qc.invalidateQueries({ queryKey: ["enrolments"] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const overflow = Math.max(0, selected.size - seatsLeft);
  return (
    <>
        <DialogHeader>
          <DialogTitle>Enrol participants</DialogTitle>
          <DialogDescription>{seatsLeft} {seatsLeft === 1 ? "seat" : "seats"} left. Tick the people to enrol.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Search participants" placeholder="Search by name, email or reference" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        <div className="max-h-64 divide-y overflow-y-auto rounded-md border" role="group" aria-label="Participants">
          {people.isLoading ? (
            <p className="p-4 text-sm text-muted-foreground">Loading…</p>
          ) : candidates.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No available participants found.</p>
          ) : (
            candidates.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                <input type="checkbox" className="size-4 accent-primary" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                <span className="flex-1">
                  <span className="font-medium">{p.fullName}</span>
                  <span className="block text-xs text-muted-foreground">{p.company?.name} · {p.reference}</span>
                </span>
              </label>
            ))
          )}
        </div>
        {overflow > 0 && (
          <label className="flex items-start gap-2 rounded-md bg-amber-500/10 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={waitlist} onChange={(e) => setWaitlist(e.target.checked)} />
            <span>Only {seatsLeft} {seatsLeft === 1 ? "seat is" : "seats are"} left. Put the other {overflow} on the waitlist. If unticked, the whole request is rejected.</span>
          </label>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={enrol.isPending}>Cancel</Button>
          <Button disabled={selected.size === 0 || enrol.isPending} onClick={() => enrol.mutate()}>
            {enrol.isPending ? "Enrolling…" : `Enrol ${selected.size || ""}`.trim()}
          </Button>
        </DialogFooter>
    </>
  );
}
