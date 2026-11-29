import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VayuSetu — Hyperlocal Air Quality & VayuRisk-ML Dashboard",
  description:
    "Live Open-Meteo AQI & Weather, Nominatim & OpenAQ v3 station lookup, official rolling CPCB NAQI math, and VayuRisk-ML personal exposure dashboard.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">
        {children}
      </body>
    </html>
  );
}
