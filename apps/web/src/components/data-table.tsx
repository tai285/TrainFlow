"use client";

import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { AlertCircle, ChevronLeft, ChevronRight, Inbox, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PageMeta } from "@/lib/types";

interface DataTableProps<T> {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  meta?: PageMeta;
  isLoading: boolean;
  error?: Error | null;
  onRetry?: () => void;
  onPageChange: (page: number) => void;
  emptyTitle: string;
  emptyHint?: string;
}

// Server-side paginated table. Handles loading, error and empty states in one place.
export function DataTable<T>({
  columns, data, meta, isLoading, error, onRetry, onPageChange, emptyTitle, emptyHint,
}: DataTableProps<T>) {
  // TanStack Table is a known false positive for react-hooks/incompatible-library: this component does not memoise the table object.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel(), manualPagination: true });

  if (error) {
    const denied = error instanceof ApiError && error.status === 403;
    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-lg border border-destructive/30 p-10 text-center">
        {denied ? <ShieldAlert className="size-8 text-destructive" /> : <AlertCircle className="size-8 text-destructive" />}
        <div>
          <p className="font-medium">{denied ? "Access denied" : "Could not load data"}</p>
          <p className="text-sm text-muted-foreground">
            {denied ? "Your role does not include access to this area. Ask an administrator if you need it." : error.message}
          </p>
        </div>
        {onRetry && !denied && <Button variant="outline" onClick={onRetry}>Try again</Button>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => (
                  <TableHead key={h.id}>{h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}</TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 6 }, (_, i) => (
                <TableRow key={i}>
                  {columns.map((_c, j) => (
                    <TableCell key={j}><Skeleton className="h-5 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="py-14">
                  <div className="flex flex-col items-center gap-2 text-center">
                    <Inbox className="size-8 text-muted-foreground" />
                    <p className="font-medium">{emptyTitle}</p>
                    {emptyHint && <p className="text-sm text-muted-foreground">{emptyHint}</p>}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {meta && meta.total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Showing {(meta.page - 1) * meta.pageSize + 1}-{Math.min(meta.page * meta.pageSize, meta.total)} of {meta.total}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Previous page" disabled={meta.page <= 1} onClick={() => onPageChange(meta.page - 1)}>
              <ChevronLeft className="size-4" />
            </Button>
            <span>Page {meta.page} of {meta.totalPages}</span>
            <Button variant="outline" size="icon" aria-label="Next page" disabled={meta.page >= meta.totalPages} onClick={() => onPageChange(meta.page + 1)}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
