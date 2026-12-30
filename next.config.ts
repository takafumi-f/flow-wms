import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['postgres'],
  // next dev が AI ツール向けの指示書（AGENTS.md）を自動で作らないようにする
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
