import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { ThemeProvider } from "@/providers/theme-provider";
import { WalletProvider } from "@/providers/wallet-provider";
import { MarketsProvider } from "@/providers/markets-provider";
import { RoundProvider } from "@/providers/round-provider";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { WalletDialog } from "@/components/layout/WalletDialog";
import { site } from "@/data/site";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: site.title,
    template: `%s · ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  keywords: ["ElyStakes", "$STAKES", "Elysium", "HYPE", "prediction market", "on-chain", "staking", "calibration"],
  openGraph: {
    type: "website",
    siteName: site.name,
    title: site.title,
    description: site.description,
    url: "/",
    locale: "en_US",
  },
  alternates: { canonical: "/" },
  twitter: {
    card: "summary_large_image",
    site: "@ElyStakes",
    creator: "@ElyStakes",
    title: site.title,
    description: site.description,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#060708" },
    { media: "(prefers-color-scheme: light)", color: "#f6f4ef" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable} dark`}>
      <body className="min-h-dvh">
        <ThemeProvider>
          <WalletProvider>
            <MarketsProvider>
            <RoundProvider>
            <a
              href="#main"
              className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-md focus:bg-accent-solid focus:px-3 focus:py-2 focus:text-accent-ink"
            >
              Skip to content
            </a>
            <Navbar />
            <main id="main">{children}</main>
            <Footer />
            <WalletDialog />
            </RoundProvider>
            </MarketsProvider>
          </WalletProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
