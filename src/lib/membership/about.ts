// @/lib/membership/about.ts
import { Target, Eye } from 'lucide-react'; // استيراد الأيقونات المناسبة للصورة

interface CardType {
  title: string;
  desc: string;
  icon: React.ElementType;
}

export const ABOUT_CONTENT: {
  badge: string;
  headlineTitle: string;
  headlineHighlight: string;
  description: string;
  cards: CardType[];
} = {
  badge: "About Us",
  headlineTitle: "We Are",
  headlineHighlight: "British Academy",
  description: "A specialised security and safety training platform serving organisations and individuals.",

  cards: [
    {
      title: "Our Mission",
      desc: "Providing professional security training that enables individuals and companies to elevate security and safety standards.",
      icon: Target
    },
    {
      title: "Our Vision",
      desc: "To be the leading security training platform in the Middle East and Africa by 2030.",
      icon: Eye // أيقونة العين للرؤية
    }
  ]
};