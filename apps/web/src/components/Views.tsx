"use client";
import dynamic from "next/dynamic";

// The design components read window/document, so they render on the client only.
export const MainView = dynamic(() => import("../dc/Main"), { ssr: false });
export const DemoView = dynamic(() => import("../dc/Demo"), { ssr: false });
export const DocsView = dynamic(() => import("../dc/Docs"), { ssr: false });
export const AppView = dynamic(() => import("../dc/App"), { ssr: false });
