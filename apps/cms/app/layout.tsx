import type { Metadata } from 'next';
import { Fredoka, Inter } from 'next/font/google';
import '@wordfall/design-tokens/tokens.css';
import './globals.css';

// Weight lists mirror `@wordfall/design-tokens`'s `tokens.font.*.weights`
// (500/600/700 Fredoka, 400/500/600 Inter) — kept as literal string arrays
// (rather than derived via `.map(String)`) because `next/font/google`'s
// generated types only accept each font's own known-valid weight-string
// literals, not an arbitrary `string[]`.
const fredoka = Fredoka({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--wf-font-display',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--wf-font-body',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Wordfall CMS',
  description: 'Content management for Wordfall.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fredoka.variable} ${inter.variable}`}>
      <body>{children}</body>
    </html>
  );
}
