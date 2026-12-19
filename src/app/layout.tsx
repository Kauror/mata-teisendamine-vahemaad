import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Nunito } from 'next/font/google';
import { OfflineProvider } from '@/app/components/offline/OfflineProvider';
import { OfflineStatusBar, UpdateAvailableNotice } from '@/app/components/offline/OfflineStatusBar';
import PeekModeBanner from '@/app/components/PeekModeBanner';
import ClientErrorReporter from '@/app/components/ClientErrorReporter';

// Self-hosted by next/font: the files land under _next/static and therefore in
// the service worker's precache, so headings keep their face offline. A
// fonts.googleapis.com <link> would break exactly that.
const nunito = Nunito({
  // `subsets` only says which files are preloaded; the stylesheet still
  // carries every subset's @font-face, so š and ž fetch the latin-ext file
  // when a page shows them (and the offline precache keeps it, see
  // scripts/precache-selection.mjs). Preloading it cost every first visit
  // 36 KB before the first paint (speed audit 19.12).
  subsets: ['latin'],
  weight: ['600', '700', '800', '900'],
  variable: '--font-nunito',
  display: 'swap'
});

export const metadata: Metadata = {
  title: 'harjutaja',
  description: 'Kiuri ja Kirsi harjutuste äpp',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'harjutaja'
  }
};

export const viewport: Viewport = {
  themeColor: '#1E9BF0'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="et" className={nunito.variable}>
      <body>
        <OfflineProvider>
          <PeekModeBanner />
          <UpdateAvailableNotice />
          {children}
          <OfflineStatusBar />
          <ClientErrorReporter />
        </OfflineProvider>
      </body>
    </html>
  );
}
