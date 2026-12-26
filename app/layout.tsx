import type { Metadata, Viewport } from "next";
import { SITE_ORIGINS } from "@/lib/site-domains";
import "./globals.css";
import "./refinement.css";
import "./experience.css";
import "./glass.css";
import "./motion.css";
import "./workspace.css";
import "./workspace-light.css";
import { ExperienceProvider } from "@/components/experience-provider";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGINS.marketing),
  title: "OrbitFlow — Lead follow-up for service businesses",
  description: "Collect leads from your website, see who needs a reply and chat on WhatsApp from your own number. One private workspace for your whole team.",
  applicationName: "OrbitFlow",
  robots: { index: true, follow: true },
  openGraph: { title: "OrbitFlow — No lead left waiting", description: "Website leads, follow-ups and WhatsApp chats in one private workspace.", type: "website", siteName: "OrbitFlow", images: [{ url: "/images/orbitflow-share.jpg", width: 1200, height: 630, alt: "OrbitFlow. No lead left waiting." }] },
  twitter: { card: "summary_large_image" },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export const viewport: Viewport = { themeColor: "#0c1421" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/plus-jakarta-sans-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body className="antialiased orbit-ui"><ExperienceProvider>{children}</ExperienceProvider></body>
    </html>
  );
}
