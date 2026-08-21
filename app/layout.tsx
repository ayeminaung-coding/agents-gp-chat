import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgentChat",
  description:
    "Facilitates real-time group chats for agents using AI models to discuss various topics.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div id="root">{children}</div>
      </body>
    </html>
  );
}
