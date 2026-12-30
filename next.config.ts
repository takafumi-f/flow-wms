import type { NextConfig } from 'next';

const isProduction = process.env.NODE_ENV === 'production';

// Content-Security-Policy は、表示のたびに番号が変わるため src/proxy.ts で付ける
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ...(isProduction
    ? [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
  serverExternalPackages: ['postgres', 'pdfkit'],
  // next dev が AI ツール向けの指示書（AGENTS.md）を自動で作らないようにする
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
