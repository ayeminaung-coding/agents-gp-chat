import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The parent directory still holds the Vite app's lockfile; pin the root here
  // so Turbopack doesn't infer it and treat this app as a nested workspace.
  turbopack: { root: __dirname },
};

export default nextConfig;
