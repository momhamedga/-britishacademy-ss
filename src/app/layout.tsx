import type { Metadata, Viewport } from "next";
import { Syne, Inter, Archivo, Source_Serif_4 } from "next/font/google";
import "./globals.css";
import NextTopLoader from 'nextjs-toploader';
import AnimatedFavicon from "@/components/ui/AnimatedFavicon";

// 1. تعريف الخطوط بـ Variable لسهولة الاستخدام في Tailwind
const syne = Syne({ 
  subsets: ["latin"], 
  variable: "--font-syne", 
  weight: ["400", "700", "800"], 
  display: "swap" 
});

const inter = Inter({ 
  subsets: ["latin"], 
  variable: "--font-inter", 
  display: "swap" 
});

const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-admin",
  weight: ["400", "500", "600", "700", "800"],
  display: "swap"
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-serif",
  weight: ["400", "500", "600", "700"],
  display: "swap"
});

// 2. إعدادات الـ Viewport
export const viewport: Viewport = { 
  width: "device-width", 
  initialScale: 1, 
  maximumScale: 1, 
  themeColor: "#000B21" 
};

// 3. الـ Global Metadata
export const metadata: Metadata = {
  title: { 
    default: "British Academy | Elite Security Training", 
    template: "%s | British Academy" 
  },
  description: "Pioneering international excellence in security training.",
  icons: {
    icon: [
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/logo.webp", type: "image/webp" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${syne.variable} ${inter.variable} ${archivo.variable} ${sourceSerif.variable} antialiased`} suppressHydrationWarning={true}>
        <NextTopLoader color="#D4AF37" showSpinner={false}  />
        
        <AnimatedFavicon />
        
     
        {children}
      </body>
    </html>
  );
}