import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "AtlasCite",
  description: "A grounded AI workspace for academic research.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-Hant">
      <body>{children}</body>
    </html>
  );
}
