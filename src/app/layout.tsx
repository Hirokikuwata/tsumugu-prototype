import type { Metadata, Viewport } from "next";
import { SplashScreen } from "@/components/splash-screen";
import { SPLASH_SCRIPT } from "@/lib/splash";
import "./globals.css";

export const metadata: Metadata = {
  title: "つむぐ Tsumugu",
  description: "あなたが教えたことを覚えて、少しずつ成長するAIキャラクターとの会話アプリ",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#faf7f0",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-splash is set by the inline script before hydration.
    <html lang="ja" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SPLASH_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <SplashScreen />
        {children}
      </body>
    </html>
  );
}
