"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ThemeProvider } from "next-themes";
import { useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { ApiError } from "@/lib/api-client";

export function Providers({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [client] = useState(() => {
    // An expired session on ANY request sends the user to the login page.
    const onUnauthenticated = (e: unknown) => {
      if (e instanceof ApiError && e.status === 401 && !window.location.pathname.startsWith("/login")) {
        router.replace("/login");
        router.refresh();
      }
    };
    return new QueryClient({
      queryCache: new QueryCache({ onError: onUnauthenticated }),
      mutationCache: new MutationCache({ onError: onUnauthenticated }),
      defaultOptions: {
        queries: {
          staleTime: 15_000,
          // Do not retry client errors (404, 403...): the answer will not change.
          retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
          refetchOnWindowFocus: false,
        },
      },
    });
  });

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={client}>
        {children}
        <Toaster richColors position="top-right" />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
