/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@quaestor/aevum", "@quaestor/sdk", "@quaestor/agent"],
  serverExternalPackages: ["pg", "ioredis"],
  webpack: (config) => {
    // Workspace packages import with explicit .ts extensions.
    config.resolve.extensionAlias = { ".js": [".ts", ".js"] };
    // WalletConnect / RainbowKit optional deps that aren't used server-side.
    config.externals.push("pino-pretty", "lokijs", "encoding");
    return config;
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};
export default nextConfig;
