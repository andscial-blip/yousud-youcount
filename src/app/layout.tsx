import type { Metadata, Viewport } from 'next';
// identità VISIO (8/12/2026): Roboto per i testi, Roboto Condensed per titoli, numeri e marchio
import '@fontsource/roboto/latin-400.css';
import '@fontsource/roboto/latin-500.css';
import '@fontsource/roboto/latin-700.css';
import '@fontsource/roboto-condensed/latin-500.css';
import '@fontsource/roboto-condensed/latin-600.css';
import '@fontsource/roboto-condensed/latin-700.css';
import './cairn-base.css';
import './cairn-ds.css';
import './globals.css';
import './visio.css';
import { RegisterSW } from '@/components/RegisterSW';
import { guestLang } from '@/lib/session';

// titolo e descrizione nella lingua di chi guarda (16/11: accesso, pagina senza rete e 404 avevano il titolo in italiano con il testo in francese)
export async function generateMetadata(): Promise<Metadata> { const fr = (await guestLang()) === 'fr'; return {
  title: { default: fr ? 'YouCount · Comptabilité YouSud' : 'YouCount · Contabilità YouSud', template: '%s · YouCount' },
  description: fr ? 'Chaque dépense, son justificatif. Comptabilité de YouSud ODV.' : 'Ogni spesa, il suo giustificativo. Contabilità di YouSud ODV.',
  applicationName: 'YouCount',
  appleWebApp: { capable: true, title: 'YouCount', statusBarStyle: 'default' },
  icons: { icon: '/favicon.ico', apple: '/icons/apple-touch-icon.png' },
  robots: { index: false, follow: false },
}; }

export const viewport: Viewport = {
  themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#0F1A16' }, { color: '#FFF8EC' }],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it" suppressHydrationWarning>
      <body>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
