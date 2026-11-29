import type { ReactNode } from "react";
import Script from "next/script";
import "../styles/quaestor.css";
import "../styles/base.css";
import "../styles/glass.css";
import "../styles/responsive.css";
import SmoothScroll from "@/components/SmoothScroll";
import { Bricolage_Grotesque, Plus_Jakarta_Sans, Geist_Mono, Instrument_Serif } from "next/font/google";

// Self-hosted at build time: no render-blocking request to Google on page load.
const display = Bricolage_Grotesque({ subsets: ["latin"], axes: ["opsz"], variable: "--f-display", display: "swap" });
const body = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--f-body", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--f-mono", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--f-serif", display: "swap" });

export const metadata = {
  title: "Quaestor: agents earn their spending limits",
  description: "An agent wallet on QDay Aevum where AI agents earn their spending limits, and can't pay a contract that hasn't been checked.",
  icons: { icon: "/favicon.svg" },
};

export const viewport = { width: "device-width", initialScale: 1, themeColor: "#EEEBE4" };

// Set the theme class before first paint so dark mode never flashes light.
const THEME_BOOT = `try{var t=JSON.parse(localStorage.getItem("q.theme")||'"light"');if(t==="dark"){var d=document.documentElement;d.classList.add("dark","dark-bg");d.style.colorScheme="dark"}}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // Browser extensions add attributes to <html>/<body>; that isn't a real hydration mismatch.
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${body.variable} ${mono.variable} ${serif.variable}`}>
      <body suppressHydrationWarning>
        <Script id="q-theme-boot" strategy="beforeInteractive">{THEME_BOOT}</Script>
        <div className="q-ambient" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <SmoothScroll />
        {children}
        {/* three.js r147 + RoundedBoxGeometry + RoomEnvironment (MIT), exposed as window.THREE for the 3D bot */}
        <Script src="/vendor/three-quaestor.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
