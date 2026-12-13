import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep Playwright & web-push as Node external packages
  serverExternalPackages: ["playwright", "web-push"],
};

export default nextConfig;
