"use client";
import "@/lib/polyfills"; // Must be first — provides Promise.withResolvers for older browsers
import { SessionProvider } from "next-auth/react";
import { useEffect } from "react";

export default function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // Pre-initialize the worker as soon as the user hits the Dashboard
    const warmUpWorker = async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        console.log("[Providers] PDF Worker pre-loaded and warmed up");
      } catch (e) {
        console.error("[Providers] PDF Worker warm-up failed", e);
      }
    };

    warmUpWorker();
  }, []);

  return (
    <SessionProvider refetchInterval={60} refetchOnWindowFocus>
      {children}
    </SessionProvider>
  );
}
