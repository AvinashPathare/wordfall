import type { NextConfig } from 'next';

// ADR 0001: workspace packages ship raw TS; every consumed @wordfall/*
// package must be listed here so Next.js transpiles it. Extend this array
// as D2/D3 pull in more workspace packages.
const nextConfig: NextConfig = {
  transpilePackages: ['@wordfall/content-schema', '@wordfall/tooling'],
};

export default nextConfig;
