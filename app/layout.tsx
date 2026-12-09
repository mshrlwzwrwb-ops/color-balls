import type { Metadata, Viewport } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "Color Balls | Offline Games & Leaderboard",
  description: "Three colorful games that work offline, with an automatically updating leaderboard.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/color-balls-icon-512.png",
    apple: "/color-balls-icon-192.png",
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b0f19",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="bg-background">
      <body>{children}</body>
    </html>
  )
}
