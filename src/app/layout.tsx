import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import Providers from "@/components/Providers";

export const metadata: Metadata = {
  title: "InsureCRM — Insurance Agent Management",
  description:
    "Professional CRM for insurance agents to manage customer policies across Motor, Medical, Fire, and Life insurance types.",
  // Ensure correct canonical URL — eliminates http→https redirect for crawlers
  metadataBase: new URL(
    process.env.NEXTAUTH_URL ?? "https://insurance-crm.vercel.app",
  ),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Preload the local PDF worker to eliminate network lag during extraction */}
        <link 
          rel="preload" 
          href="/pdf.worker.min.mjs" 
          as="script" 
          type="text/javascript"
        />
        <script dangerouslySetInnerHTML={{ __html: `
          (function() {
            try {
              var theme = localStorage.getItem('theme');
              if (theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
                document.documentElement.setAttribute('data-theme', 'dark');
              }
            } catch(e) {}
          })();
        `}} />
      </head>
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
