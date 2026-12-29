import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, DM_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { AdminAuthProvider } from '@/components/AdminAuthProvider';
import { PwaRuntime } from '@/components/PwaRuntime';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-plus-jakarta',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-dm-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
});

export const viewport: Viewport = {
  themeColor: '#1d4ed8',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'SES Portal — Branch Billing & GST Invoice Portal',
  description:
    'SES Portal branch billing and invoice portal with automatic GST calculations, field validation, and an administrative ledger dashboard.',
  applicationName: 'SES Portal',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'SES Portal',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  openGraph: {
    title: 'SES Portal — Branch Billing & GST Invoice Portal',
    description:
      'SES Portal branch billing and invoice portal with automatic GST calculations, field validation, and an administrative ledger dashboard.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SES Portal — Branch Billing & GST Invoice Portal',
    description:
      'SES Portal branch billing and invoice portal with automatic GST calculations, field validation, and an administrative ledger dashboard.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased" suppressHydrationWarning>
        <AdminAuthProvider>{children}</AdminAuthProvider>
        <PwaRuntime />
      </body>
    </html>
  );
}
