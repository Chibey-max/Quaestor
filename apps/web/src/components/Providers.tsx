"use client";
import "@rainbow-me/rainbowkit/styles.css";
import { RainbowKitProvider, lightTheme, darkTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { reconnect } from "wagmi/actions";
import { useEffect, useState, type ReactNode } from "react";
import { wagmiConfig } from "@/lib/wagmi";

/**
 * Reconnect only through the wallet used last time. wagmi's default walks every connector in turn,
 * WalletConnect included, and its relay start-up kept the console on "Reconnecting…" for 10+ s.
 */
function useFastReconnect() {
  useEffect(() => {
    void (async () => {
      let recent: string | null | undefined;
      try {
        recent = (await wagmiConfig.storage?.getItem("recentConnectorId")) as string | null | undefined;
      } catch {
        recent = null;
      }
      if (!recent) return;
      // Extension wallets announce themselves (EIP-6963) a moment after load.
      let pick = wagmiConfig.connectors.filter((c) => c.id === recent);
      for (let i = 0; i < 10 && !pick.length; i++) {
        await new Promise((r) => setTimeout(r, 100));
        pick = wagmiConfig.connectors.filter((c) => c.id === recent);
      }
      // Unknown id (e.g. a connector this build no longer ships): try the browser's own wallets only.
      if (!pick.length) pick = wagmiConfig.connectors.filter((c) => c.type === "injected");
      if (pick.length) await reconnect(wagmiConfig, { connectors: pick }).catch(() => {});
    })();
  }, []);
}

function useDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.classList.contains("dark"));
    read();
    window.addEventListener("q-theme", read);
    return () => window.removeEventListener("q-theme", read);
  }, []);
  return dark;
}

export default function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient());
  useFastReconnect();
  const dark = useDark();
  const theme = (dark ? darkTheme : lightTheme)({ accentColor: "#14B8A6", accentColorForeground: "#03211D", borderRadius: "large", fontStack: "system", overlayBlur: "large" });
  return (
    <WagmiProvider config={wagmiConfig} reconnectOnMount={false}>
      <QueryClientProvider client={qc}>
        <RainbowKitProvider theme={theme} modalSize="compact">
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
