/** @type {import('next').NextConfig} */
const isDesktopExport = process.env.NEXT_PUBLIC_DESKTOP_EXPORT === '1'

const nextConfig = {
  outputFileTracingRoot: __dirname,
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  reactStrictMode: true,
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },
  poweredByHeader: false,
  compress: true,
  ...(isDesktopExport
    ? {
        distDir: '.next-desktop',
        output: 'export',
        images: { unoptimized: true },
      }
    : {
        async headers() {
          return [
            {
              source: '/(.*)',
              headers: [
                {
                  key: 'X-Content-Type-Options',
                  value: 'nosniff',
                },
                {
                  key: 'X-Frame-Options',
                  value: 'DENY',
                },
                {
                  key: 'Referrer-Policy',
                  value: 'strict-origin-when-cross-origin',
                },
                {
                  key: 'Content-Security-Policy',
                  value: [
                    "default-src 'self'",
                    process.env.NODE_ENV === 'production'
                      ? "script-src 'self' 'unsafe-inline'"
                      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
                    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
                    "font-src 'self' data: https://fonts.gstatic.com",
                    "img-src 'self' data: blob: https:",
                    "connect-src 'self'",
                    "frame-ancestors 'none'",
                    "object-src 'none'",
                    "base-uri 'self'",
                  ].join('; '),
                },
              ],
            },
          ]
        },
      }),
}
module.exports = nextConfig
