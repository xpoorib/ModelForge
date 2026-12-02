import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { AuthGate } from '@/components/auth-gate';

export const metadata: Metadata = {
  title: 'ModelForge — Build ML models from natural language',
  description:
    'Describe your goal, connect an AI provider, and ModelForge builds, trains, evaluates, and deploys your custom machine-learning model.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <AuthGate>{children}</AuthGate>
        </ThemeProvider>
      </body>
    </html>
  );
}
