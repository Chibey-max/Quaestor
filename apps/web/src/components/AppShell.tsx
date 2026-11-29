"use client";
import dynamic from "next/dynamic";
import Splash from "./Splash";

// Wallet providers (WalletConnect touches indexedDB) and the design component need the browser,
// so the whole console renders client-side only.
const Console = dynamic(
  async () => {
    const [{ default: Providers }, { default: AppContainer }] = await Promise.all([import("./Providers"), import("./AppContainer")]);
    return function ConsoleRoot() {
      return (
        <Providers>
          <AppContainer />
        </Providers>
      );
    };
  },
  { ssr: false, loading: () => <Splash /> },
);

export default function AppShell() {
  return <Console />;
}
