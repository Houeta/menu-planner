import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Standalone output keeps the Docker runtime stage minimal (SPEC §1: one image).
  output: 'standalone',
  // @libsql/client resolves native bindings at runtime and must not be bundled.
  serverExternalPackages: ['@libsql/client'],
  typescript: {
    // Type errors must fail the build; `npm run typecheck` is the fast local gate.
    ignoreBuildErrors: false,
  },
};

export default nextConfig;
