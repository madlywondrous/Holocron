import type { Metadata, Viewport } from 'next'
import { Inter, JetBrains_Mono } from 'next/font/google'
import { ErrorBoundary } from '@/components/chat/ErrorBoundary'
import { MainLayout } from '@/components/chat/MainLayout'
import { ThemeProvider } from '@/components/providers'
import 'highlight.js/styles/github-dark.css'
import './globals.css'

const inter = Inter({
  display: 'swap',
  subsets: ['latin'],
  variable: '--font-sans',
})

const jetbrainsMono = JetBrains_Mono({
  display: 'swap',
  subsets: ['latin'],
  variable: '--font-mono',
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export const metadata: Metadata = {
  title: 'Holocron',
  description: 'Lightweight local-first chat client with streaming responses.',
  icons: {
    icon: '/holocron-icon.svg',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=localStorage.getItem('holocron-theme-preset');if(p==='default')p='cursor';if(p&&p!=='holocron')document.documentElement.setAttribute('data-theme',p);if('__TAURI_INTERNALS__' in window)document.documentElement.setAttribute('data-tauri','true');}catch(e){}})();`,
          }}
        />
      </head>
      <body className="font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <ErrorBoundary>
            <MainLayout>{children}</MainLayout>
          </ErrorBoundary>
        </ThemeProvider>
      </body>
    </html>
  )
}
