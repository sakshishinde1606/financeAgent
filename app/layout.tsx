import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AlphaQuant — Financial Intelligence",
  description: "Real-time market analysis with LightGBM, Isolation Forest, and keyword-lexicon news sentiment.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
