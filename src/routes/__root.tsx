/// <reference types="vite/client" />
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router';
import { type ReactNode, useEffect } from 'react';
import appCss from '../index.css?url';

export const Route = createRootRoute({
  headers: ({ ssr }) => {
    const nonce = ssr?.nonce;
    if (process.env.NODE_ENV !== 'production' || !nonce) return undefined;
    return {
      'Content-Security-Policy': [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        "manifest-src 'self'",
      ].join('; '),
    };
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1.0, viewport-fit=cover' },
      { title: 'Totale Traxs — Project Management & Scheduling' },
      {
        name: 'description',
        content:
          'Precision project management, critical-path Gantt scheduling, dependency engine, calendar, and time tracking workspace.',
      },
      { property: 'og:title', content: 'Totale Traxs — Project Management & Scheduling' },
      {
        property: 'og:description',
        content:
          'Precision project management, critical-path Gantt scheduling, dependency engine, calendar, and time tracking workspace.',
      },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'theme-color', content: '#F6F3EC' },
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
      { name: 'apple-mobile-web-app-title', content: 'Totale Traxs' },
    ],
    links: [
      { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'stylesheet', href: appCss },
    ],
    scripts: [{ src: '/theme-init.js' }],
  }),
  component: RootComponent,
});

function RootComponent() {
  useEffect(() => {
    try {
      if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
      if (import.meta.env.DEV) {
        void navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
          .catch(() => {});
        try {
          if ('caches' in window && window.caches) {
            void window.caches
              .keys()
              .then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))))
              .catch(() => {});
          }
        } catch {
          // Ignore CacheStorage SecurityError in restricted cross-site iframes
        }
        return;
      }
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    } catch {
      // Ignore ServiceWorker SecurityError in restricted cross-site iframes
    }
  }, []);

  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="bg-[var(--bg-canvas)] text-[var(--text-primary)] antialiased selection:bg-[#D9411E]/18 selection:text-[var(--text-primary)]">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
