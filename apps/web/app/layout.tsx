import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { ThemeProvider } from '../components/theme-provider';
import { StoreProvider } from '../context/store-context';
import { AuthProvider } from '../context/auth-context';
import { StoreInfoProvider } from '../context/store-info-context';
import { Header } from '../components/layout/header';
import { Footer } from '../components/layout/footer';
import { TrackingProvider } from '../components/tracking/tracking-provider';
import { loadStoreInfo } from '../lib/store-info';
import { resolveMediaUrl } from '../lib/catalog';
import './globals.css';

const plusJakartaSans = localFont({
  src: './fonts/PlusJakartaSans-Variable.woff2',
  weight: '200 800',
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const spaceGrotesk = localFont({
  src: './fonts/SpaceGrotesk-Variable.woff2',
  weight: '300 700',
  variable: '--font-space-grotesk',
  display: 'swap',
});

const materialSymbols = localFont({
  // Only the icons in use; rebuild with `node scripts/subset-icons.mjs` after adding one.
  src: './fonts/MaterialSymbolsOutlined-Subset.woff2',
  weight: '100 700',
  variable: '--font-material-symbols',
  display: 'swap',
});

/** Only shown while the API is unavailable; the real values come from the dashboard. */
const FALLBACK_TITLE = 'Online store';
const FALLBACK_ICON = '/favicon.ico';

/** Makes relative image and canonical URLs absolute for link previews. */
const metadataBase = (() => {
  try {
    return new URL(process.env.SITE_URL || 'http://localhost:3000');
  } catch {
    return undefined;
  }
})();

export async function generateMetadata(): Promise<Metadata> {
  const store = await loadStoreInfo();
  const name = store?.name || FALLBACK_TITLE;
  return {
    metadataBase,
    // Product pages set their own title: "Product | Store".
    title: { default: name, template: `%s | ${name}` },
    description: store?.description || undefined,
    icons: { icon: (store?.logo && resolveMediaUrl(store.logo)) || FALLBACK_ICON },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const messages = await getMessages();
  const store = await loadStoreInfo();
  const isRtl = locale === 'ar';

  return (
    <html
      lang={locale}
      dir={isRtl ? 'rtl' : 'ltr'}
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${spaceGrotesk.variable} ${materialSymbols.variable}`}
    >
      <body
        className="font-body-md text-body-md bg-background text-on-surface antialiased selection:bg-primary-container selection:text-surface-container-lowest transition-colors duration-200 min-h-screen flex flex-col"
      >
        <NextIntlClientProvider messages={messages} locale={locale}>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange={false}
          >
            <StoreProvider>
              <AuthProvider>
                <StoreInfoProvider initialStore={store}>
                  <Header currentLocale={locale} />
                  <div className="flex-1">{children}</div>
                  <Footer />
                  <TrackingProvider />
                </StoreInfoProvider>
              </AuthProvider>
            </StoreProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
