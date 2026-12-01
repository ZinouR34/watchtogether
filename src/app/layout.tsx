import type { Metadata, Viewport } from "next";
import { Archivo, Figtree, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getDictionary } from "@/lib/i18n";
import { I18nProvider } from "@/lib/i18n/client";
import { defaultLocale, getDirection } from "@/lib/i18n/config";
import "./globals.css";

const display = Archivo({
  variable: "--font-display",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

const body = Figtree({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
});

const mono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "WatchTogether",
    template: "%s · WatchTogether",
  },
  description:
    "Hang out with friends in groups with text and voice channels, and share your screen in voice — smooth up to 120 fps.",
};

export const viewport: Viewport = {
  themeColor: "#07070b",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const dictionary = getDictionary(defaultLocale);
  return (
    <html
      lang={defaultLocale}
      dir={getDirection(defaultLocale)}
      className={`dark ${display.variable} ${body.variable} ${mono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <I18nProvider dictionary={dictionary}>
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
          {/* Below the 48px header bar on the right: never covers header tabs or the message box. */}
          <Toaster position="top-right" offset={{ top: 60, right: 16 }} mobileOffset={{ top: 60 }} />
        </I18nProvider>
      </body>
    </html>
  );
}
