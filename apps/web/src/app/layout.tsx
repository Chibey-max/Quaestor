import type { ReactNode } from "react";

export const metadata = {
  title: "Quaestor",
  description: "Agents earn their spending limits and can't pay a contract that hasn't been checked.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
