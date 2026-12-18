"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Shown once. The server keeps only a hash, so this is the only chance to pass it on.
export function TempPasswordDialog({
  value, onClose,
}: { value: { name: string; email?: string; password: string } | null; onClose: () => void }) {
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{value && <Body value={value} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function Body({ value, onClose }: { value: { name: string; email?: string; password: string }; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Temporary password for {value.name}</DialogTitle>
        <DialogDescription>
          Give this to them through a private channel. It will not be shown again, and they should change it after signing in
          (account menu, Change password).
        </DialogDescription>
      </DialogHeader>
      {value.email && <p className="text-sm text-muted-foreground">Sign-in email: {value.email}</p>}
      <div className="flex items-center gap-2">
        <code className="flex-1 select-all rounded-md border bg-muted px-3 py-2 font-mono text-sm" aria-label="Temporary password">{value.password}</code>
        <Button
          variant="outline" size="icon" aria-label="Copy password"
          onClick={() => {
            void navigator.clipboard?.writeText(value.password).then(() => setCopied(true)).catch(() => undefined);
          }}
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        </Button>
      </div>
      <DialogFooter><Button onClick={onClose}>Done</Button></DialogFooter>
    </>
  );
}
