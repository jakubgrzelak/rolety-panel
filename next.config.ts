import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // czcionka do PDF oferty i obrazki sprawdzianu bota czytane z dysku: musi trafić do funkcji na Vercelu
  outputFileTracingIncludes: { '/api/**': ['./assets/**'] },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }];
  },
};
export default config;
