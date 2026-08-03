// ============================================================================
// TradOS — Root Layout
// ============================================================================

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TradOS — Behavioral Risk Terminal",
  description: "Pre-trade behavioral intervention layer for funded prop traders",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
