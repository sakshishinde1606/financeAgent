import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  /* Core configuration options */
  turbopack: {
    // Explicitly forces Turbopack to only look inside this exact folder directory
    root: path.join(__dirname),
  },
};

export default nextConfig;