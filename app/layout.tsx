import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgentChat",
  description:
    "Facilitates real-time group chats for agents using AI models to discuss various topics.",
  robots: { index: false, follow: false },
};

// viewportFit lets the input bar pad itself past the home indicator on
// notched phones. Zoom is deliberately left unrestricted.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#06060f",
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
