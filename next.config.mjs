/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production';

let r2CustomOrigin = null;
let r2CustomHostname = null;
if (process.env.R2_PUBLIC_URL) {
  try {
    const parsedR2 = new URL(process.env.R2_PUBLIC_URL.trim());
    if (parsedR2.protocol === 'https:' && !parsedR2.hostname.endsWith('.r2.dev')) {
      r2CustomOrigin = parsedR2.origin;
      r2CustomHostname = parsedR2.hostname;
    }
  } catch {
    // Ignora R2_PUBLIC_URL malformada na leitura estática de config
  }
}

const extraOrigin = r2CustomOrigin ? ` ${r2CustomOrigin}` : '';

const cspDirectives = [
  "default-src 'self'",
  isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://*.supabase.co https://*.r2.dev https://*.r2.cloudflarestorage.com${extraOrigin}`,
  `media-src 'self' blob: https://*.supabase.co https://*.r2.dev https://*.r2.cloudflarestorage.com${extraOrigin}`,
  "font-src 'self' data:",
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.r2.dev https://*.r2.cloudflarestorage.com${extraOrigin}`,
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
];

if (isProd) {
  cspDirectives.push('upgrade-insecure-requests');
}

const cspHeader = cspDirectives.join('; ');

const localPatterns = [
  {
    pathname: '/images/**',
  },
  {
    pathname: '/**',
    search: '',
  },
];

const remotePatterns = [
  {
    protocol: 'https',
    hostname: '**.supabase.co',
  },
  {
    protocol: 'https',
    hostname: '**.r2.dev',
  },
];

if (r2CustomHostname) {
  remotePatterns.push({
    protocol: 'https',
    hostname: r2CustomHostname,
  });
}

const nextConfig = {
  reactCompiler: true,
  outputFileTracingIncludes: {
    '/api/totem/release': ['./scripts/totem/totem_fox.py', './scripts/totem/display.html'],
    '/api/admin/arenas': ['./scripts/totem/totem_fox.py', './scripts/totem/display.html'],
    '/api/admin/dispositivos/commands': ['./scripts/totem/totem_fox.py', './scripts/totem/display.html'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    localPatterns,
    remotePatterns,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: cspHeader,
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
