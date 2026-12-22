/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production';

function parseHttpsOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return {
      origin: parsed.origin,
      hostname: parsed.hostname.toLowerCase(),
      wssOrigin: parsed.origin.replace(/^https?:/, 'wss:'),
    };
  } catch {
    return null;
  }
}

const supabaseInfo = parseHttpsOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const r2RawUrl = process.env.R2_PUBLIC_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_URL;
const r2Info = parseHttpsOrigin(r2RawUrl);
const r2AccountId = process.env.R2_ACCOUNT_ID?.trim();
const r2BucketName = process.env.R2_BUCKET_NAME?.trim()?.toLowerCase();
const r2S3Origin = r2AccountId
  ? [
      `https://${r2AccountId}.r2.cloudflarestorage.com`,
      r2BucketName
        ? `https://${r2BucketName}.${r2AccountId}.r2.cloudflarestorage.com`
        : `https://*.${r2AccountId}.r2.cloudflarestorage.com`,
    ].join(' ')
  : 'https://*.r2.cloudflarestorage.com';

const supaHttpSrc = supabaseInfo ? supabaseInfo.origin : 'https://*.supabase.co';
const supaWssSrc = supabaseInfo ? supabaseInfo.wssOrigin : 'wss://*.supabase.co';
const r2HttpSrc = r2Info ? ` ${r2Info.origin}` : ' https://*.r2.dev';

const cspDirectives = [
  "default-src 'self'",
  isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supaHttpSrc}${r2HttpSrc} ${r2S3Origin}`,
  `media-src 'self' blob: ${supaHttpSrc}${r2HttpSrc} ${r2S3Origin}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supaHttpSrc} ${supaWssSrc}${r2HttpSrc} ${r2S3Origin}`,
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

const remotePatterns = [];
if (supabaseInfo?.hostname) {
  remotePatterns.push({
    protocol: 'https',
    hostname: supabaseInfo.hostname,
    pathname: '/storage/v1/object/public/**',
  });
}
if (r2Info?.hostname) {
  remotePatterns.push({
    protocol: 'https',
    hostname: r2Info.hostname,
  });
}

const nextConfig = {
  reactCompiler: true,
  ...(r2Info?.origin && !process.env.NEXT_PUBLIC_R2_PUBLIC_URL
    ? {
        env: {
          NEXT_PUBLIC_R2_PUBLIC_URL: r2Info.origin,
        },
      }
    : {}),
  outputFileTracingIncludes: {
    '/api/totem/release': ['./scripts/totem/totem_fox.py', './scripts/totem/display.html'],
    '/api/admin/arenas': ['./scripts/totem/totem_fox.py', './scripts/totem/display.html'],
    '/api/admin/dispositivos/commands': ['./scripts/totem/totem_fox.py', './scripts/totem/display.html'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 2678400,
    qualities: [75],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [32, 48, 64, 96, 128, 256, 384],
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
