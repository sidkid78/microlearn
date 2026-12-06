import './globals.css';

import type { ReactNode } from 'react';

export const metadata = {
  title: 'Microlearn',
  description: 'Daily micro-learning video drops tailored to your craft.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
