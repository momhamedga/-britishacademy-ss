import { 
  Building2, Smartphone,
  GraduationCap,
  LucideIcon,
} from "lucide-react";


// تعريف الـ Interface لضمان الـ Type Safety (TypeScript Standards)
export interface HubItem {
  id: string;
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
  accentColor: string;
}


export const ACADEMY_HUB_ITEMS: HubItem[] = [
  { 
    id: 'accredited-programs',
    title: 'Training Programmes', 
    href: '/courses', 
    icon: GraduationCap,
    description: 'Structured security and safety training',
    accentColor: 'from-gold/20 to-transparent'
  },
  { 
    id: 'corporate-training',
    title: 'Corporate Training', 
    href: '/contact', 
    icon: Building2,
    description: 'Integrated enterprise solutions',
    accentColor: 'from-gold/10 to-transparent'
  },
  { 
    id: 'learn-anywhere',
    title: 'Learn Anywhere', 
    href: '/Membership', 
    icon: Smartphone,
    description: 'Responsive platform compatible with all devices',
    accentColor: 'from-gold/30 to-transparent'
  },
];