import type { Metadata, Viewport } from "next"
import "./globals.css"

export const metadata: Metadata = {
  metadataBase: new URL("https://color-balls-tawny.vercel.app"),
  title: "Color Balls | Three Quick, Colorful Games",
  applicationName: "Color Balls",
  description: "Play three colorful games: connect matching balls, repeat the light sequence, and tap the named color. Quick, relaxing challenges you can enjoy online or offline.",
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Color Balls",
    title: "Color Balls | Three Quick, Colorful Games",
    description: "Play three colorful games: connect matching balls, repeat the light sequence, and tap the named color. Quick, relaxing challenges you can enjoy online or offline.",
  },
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
