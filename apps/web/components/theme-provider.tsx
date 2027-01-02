'use client';

import * as React from 'react';
import { ThemeProvider as NextThemesProvider } from 'next-themes';

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  // globals.css sets `color-scheme`; an inline one would override it.
  return (
    <NextThemesProvider enableColorScheme={false} {...props}>
      {children}
    </NextThemesProvider>
  );
}
