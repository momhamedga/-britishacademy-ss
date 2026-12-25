import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // تفعيل مترجم React 19 لزيادة الأداء
  reactCompiler: true,

  images: {
    // إعدادات الصور السينمائية عالية الجودة
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    qualities: [75, 90],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 3600,
    dangerouslyAllowSVG: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'vobxfk6obpccdv1q.public.blob.vercel-storage.com', // الهوست نيم بتاعك
        port: '',
        pathname: '/**', // السماح لكل الصور في كل الفولدرات
      },
    ],
  },

  experimental: {
    // تحسين استيراد المكتبات الكبيرة مثل Lucide و Framer Motion
    optimizePackageImports: ['lucide-react', 'framer-motion', 'three'],
    
    // تفعيل خاصية استعادة مكان التمرير
    scrollRestoration: true,

    // 🎯 التعديل التكتيكي: السماح للدومينات الحقيقية باستقبال وتشغيل الـ Server Actions والكوكيز بنقاء كامل
    serverActions: {
      bodySizeLimit: "5mb",
      allowedOrigins: [
        'britishacademy-ss.com',
        'www.britishacademy-ss.com',
        'britishacademy-ss.online',
        'www.britishacademy-ss.online',
        'localhost:3000'
      ]
    }
  },

  // إخفاء الـ Header لأسباب أمنية
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: "/verify",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
        ],
      },
    ];
  },
};

export default nextConfig;