const backend = process.env.INTERNAL_API_URL || 'http://127.0.0.1:4100'
export default {
  devIndicators: false,
  poweredByHeader: false,
  experimental: { proxyClientMaxBodySize: '520mb' },
  async rewrites() {
    const commercial = ['conhecer', 'termos', 'privacidade', 'exclusao-de-dados', 'contato'].map(
      (slug) => ({
        source: '/' + slug,
        destination: '/comercial/' + (slug === 'conhecer' ? '' : slug + '/') + 'index.html',
      }),
    )
    return commercial.concat(
      [{ source: '/docs', destination: '/docs/index.html' }],
      ['/api/:path*', '/mcp', '/.well-known/:path*', '/health'].map((source) => ({
        source,
        destination: backend + source,
      })),
    )
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ]
  },
}
