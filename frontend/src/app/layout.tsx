import type { Metadata } from "next";
import { Inter_Tight, JetBrains_Mono } from "next/font/google";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

// Self-hosted at build time by next/font: no runtime font requests.
const sans = Inter_Tight({
  subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-sans-face", display: "swap",
});
const mono = JetBrains_Mono({
  subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono-face", display: "swap",
});

export const viewport = { themeColor: "#050807", colorScheme: "dark" as const };

export const metadata: Metadata = {
  title: "WealthOS — Your wealth, understood",
  description:
    "Portfolio intelligence, trained market models, an AI that answers with your own numbers, "
    + "and an Autopilot that runs on paper. Research signals, not investment advice.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" data-scroll-behavior="smooth"
      className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
