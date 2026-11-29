import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'EnterpriseX · ERP Workspace',
  description: 'Integrated finance, procurement, inventory and sales operations.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
