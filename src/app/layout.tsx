import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "VayuSetu API Engine",
  description:
    "Lightweight backend-only Next.js API engine for location lookup, Open-Meteo telemetry, official CPCB NAQI math, and VayuRisk-ML.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: "2rem", lineHeight: 1.5 }}>
        {children}
      </body>
    </html>
  );
}
