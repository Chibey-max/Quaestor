import type { ReactNode } from "react";
import Script from "next/script";
import "../styles/quaestor.css";
import "../styles/base.css";

export const metadata = {
  title: "Quaestor: agents earn their spending limits",
  description: "An agent wallet on QDay Aevum where AI agents earn their spending limits, and can't pay a contract that hasn't been checked.",
  icons: { icon: "/favicon.svg" },
};

export const viewport = { width: "device-width", initialScale: 1, themeColor: "#EEEBE4" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,300..700&family=Geist:wght@300..600&family=Geist+Mono:wght@400..700&family=Instrument+Serif:ital@0;1&display=swap"
        />
      </head>
      <body>
        {children}
        {/* three.js r147 + RoundedBoxGeometry + RoomEnvironment (MIT), exposed as window.THREE for the 3D bot */}
        <Script src="/vendor/three-quaestor.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
