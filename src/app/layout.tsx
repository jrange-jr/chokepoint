import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "JR // CHOKEPOINT — Hard Fearless Draft & Macro Desk",
  description:
    "Deterministic <20ms Hard Fearless League of Legends draft solver and GRID macro desk for Cloud9 coaching staffs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
