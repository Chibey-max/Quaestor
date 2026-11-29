"use client";
import dynamic from "next/dynamic";
import Splash from "./Splash";

// The design components read window/document, so they render on the client only.
const loading = () => <Splash />;
export const MainView = dynamic(() => import("../dc/Main"), { ssr: false, loading });
export const DemoView = dynamic(() => import("../dc/Demo"), { ssr: false, loading });
export const DocsView = dynamic(() => import("../dc/Docs"), { ssr: false, loading });
export const AppView = dynamic(() => import("../dc/App"), { ssr: false, loading });
