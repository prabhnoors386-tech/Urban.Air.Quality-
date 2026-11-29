import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VayuSetu — Hyperlocal Air Quality & VayuRisk-ML Dashboard",
  description:
    "Live Open-Meteo AQI & weather, Nominatim & OpenAQ location resolution, CPCB NAQI rolling math, VayuRisk-ML simulation, and optional client-key AI insights.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
