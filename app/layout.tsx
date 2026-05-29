import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AlphaQuant — Financial Intelligence",
  description: "Real-time ML-powered market analysis. FinBERT, Isolation Forest, LightGBM.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}