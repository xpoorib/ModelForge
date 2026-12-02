/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    optimizePackageImports: ['recharts'],
  },
  async rewrites() {
    // Proxy API calls to the NestJS backend in development so the browser
    // never needs to know the backend origin (CORS-safe, preview-safe).
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.API_BASE_URL || 'http://localhost:4000'}/:path*`,
      },
    ];
  },
};

export default nextConfig;
