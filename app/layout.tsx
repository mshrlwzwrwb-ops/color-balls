import type { Metadata } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "Color Balls",
  description: "Three short, colorful games",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/color-balls-icon-512.png",
    apple: "/color-balls-icon-192.png",
  },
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
