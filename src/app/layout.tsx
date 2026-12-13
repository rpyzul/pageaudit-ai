import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import { Analytics } from '@vercel/analytics/next';
import type { Metadata } from 'next';
import { ErrorMonitor } from '@/components/ErrorMonitor';
import './globals.css';

export const metadata: Metadata = {
  title: 'PageAudit AI | SaaS Conversion Audit & n8n Webhook Workflow',
  description:
    'Audit SaaS landing pages via a 2-step AI pipeline and ship structured CRO fixes straight to n8n or any JSON webhook.',
};

const themeScript = `(function(){try{var s=localStorage.getItem('pageaudit-theme');var t=(s==='light'||s==='dark')?s:(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <ErrorMonitor />
        {children}
        {process.env.VERCEL === '1' ? <Analytics /> : null}
      </body>
    </html>
  );
}
