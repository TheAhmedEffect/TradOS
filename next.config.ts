import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A stray package-lock.json in the user's home directory caused Next.js to
  // infer C:\Users\<user> as the workspace root, which broke module resolution
  // paths and made it watch the whole home folder. Pin the root to this project.
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
