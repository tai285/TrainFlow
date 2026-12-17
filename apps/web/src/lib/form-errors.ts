import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { toast } from "sonner";
import { ApiError } from "@/lib/api-client";

// Puts API validation messages next to the right field; anything else becomes a toast.
export function applyApiError<T extends FieldValues>(e: Error, setError: UseFormSetError<T>, knownFields: string[]) {
  if (e instanceof ApiError) {
    const fields = e.fieldErrors;
    const known = Object.keys(fields).filter((k) => knownFields.includes(k));
    if (known.length > 0) {
      for (const k of known) setError(k as Path<T>, { message: fields[k] });
      return;
    }
  }
  toast.error(e.message);
}

// Money: the UI works in RM with 2 decimals, the API only ever sees integer sen.
export const rmToSen = (rm: string) => Math.round(Number(rm) * 100);
export const senToRm = (sen: number) => (sen / 100).toFixed(2);
export const isMoney = (v: string) => /^\d{1,7}(\.\d{1,2})?$/.test(v.trim());
