"use client";

import {  useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check } from 'lucide-react';

// ✅ دالات الـ Sync لمنع الـ Hydration Error نهائياً
const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

interface PricingPlan {
  name: string;
  price: string;
  features: string[];
  popular: boolean;
}

const PRICING_DATA: Record<'Individual' | 'Corporate', PricingPlan[]> = {
  Individual: [
    { name: "Basic", price: "99", features: ["3 courses per month", "Digital certificates", "Email support"], popular: false },
    { name: "Pro", price: "199", features: ["Unlimited courses", "Accredited certificates", "24/7 support", "Virtual labs access"], popular: true },
  ],
  Corporate: [
    { name: "Enterprise", price: "499", features: ["Unlimited employees", "Corporate dashboard", "Performance reports", "Dedicated trainer"], popular: false },
  ]
};

export default function PricingSection({ activeType }: { activeType: 'Corporate' | 'Individual' }) {
  // ✅ استخدام الـ Senior Hook بدلاً من useEffect
  const isMounted = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (!isMounted) return null;

  return (
    <div className="py-20 bg-slate-50/50 relative overflow-hidden">
      <div className="max-w-320 mx-auto px-6">
        
        {/* Grid الحزم */}
        <div className={`grid gap-8 justify-center ${activeType === 'Individual' ? 'md:grid-cols-2 lg:max-w-240 mx-auto' : 'max-w-110 mx-auto'}`}>
          <AnimatePresence mode="popLayout">
            {PRICING_DATA[activeType].map((plan, index) => (
              <PricingCard key={plan.name} plan={plan} index={index} />
            ))}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function PricingCard({ plan, index }: { plan: PricingPlan; index: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ delay: index * 0.1 }}
      className={`relative group p-8 rounded-[2.5rem] border transition-all duration-500 bg-white ${
        plan.popular ? 'border-gold shadow-2xl z-10' : 'border-slate-100 shadow-sm'
      }`}
    >
      {plan.popular && (
        <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-gold text-navy px-6 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest">
          Most Popular
        </div>
      )}

      <div className="mb-8">
        <h3 className="text-navy text-2xl font-black italic uppercase mb-1">{plan.name}</h3>
        <p className="text-slate-400 text-xs font-bold uppercase tracking-tighter">{plan.name} Plan Access</p>
      </div>

      <div className="mb-8">
        <p className="text-slate-500 text-xs font-bold uppercase tracking-wider">Pricing available on enquiry</p>
      </div>

      <div className="space-y-4 mb-10">
        {plan.features.map((feat: string) => (
          <div key={feat} className="flex items-center gap-3">
            <div className={`size-5 rounded-full flex items-center justify-center ${plan.popular ? 'bg-gold/20' : 'bg-slate-100'}`}>
              <Check size={12} className={plan.popular ? 'text-gold' : 'text-slate-400'} strokeWidth={4} />
            </div>
            <span className="text-slate-600 text-sm font-medium italic">{feat}</span>
          </div>
        ))}
      </div>

      <motion.button 
        whileTap={{ scale: 0.97 }}
        className={`w-full py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] transition-all ${
          plan.popular 
          ? 'bg-gold text-navy shadow-lg shadow-gold/20' 
          : 'bg-slate-50 text-slate-400 border border-slate-100 hover:bg-slate-100'
        }`}
      >
        {plan.name === 'Enterprise' ? 'Contact Us' : 'Get Started'}
      </motion.button>
    </motion.div>
  );
}