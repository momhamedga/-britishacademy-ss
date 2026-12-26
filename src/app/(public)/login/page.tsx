"use client";
import { useActionState, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, User, ShieldCheck, Loader2, UserPlus, Fingerprint, Cpu } from 'lucide-react';
import { loginToPortal } from '@/actions/portal-auth';
import Link from 'next/link';

export default function PortalLoginPage() {
  const [state, formAction, isPending] = useActionState(loginToPortal, null);
  const [isDetected, setIsDetected] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ studentId?: string; accessCode?: string }>({});

  const handleIdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setIsDetected(e.target.value.toUpperCase().startsWith('BA-'));
    if (fieldErrors.studentId) setFieldErrors((prev) => ({ ...prev, studentId: undefined }));
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const form = new FormData(e.currentTarget);
    const idVal = String(form.get("studentId") ?? "").trim();
    const codeVal = String(form.get("accessCode") ?? "").trim();
    const next: { studentId?: string; accessCode?: string } = {};
    if (!idVal) next.studentId = "Enter your student ID.";
    if (!codeVal) next.accessCode = "Enter your access key.";
    setFieldErrors(next);
    if (Object.keys(next).length > 0) {
      e.preventDefault();
    }
  };

  return (
    // 🛰️ تكتيك الهروب والمساحة الموزونة: استبدال m-40 بـ pt-28 للموبايل وpt-40 للديسك توب
    <main className="min-h-screen w-full flex justify-center relative overflow-hidden px-4 pt-28 pb-16 md:pt-40 bg-transparent">
      
      {/* 🌌 Background Elements - Soft Accents */}
      <div className="absolute inset-0 z-0 pointer-events-none">
        {/* تصحيح كلاس الـ bg-size للـ Grid الهندسي */}
        <div className="absolute inset-0 bg-grid-slate-200/30 bg-[size:30px_30px] [mask-image:radial-gradient(white,transparent_85%)]" />
        {/* هالة ضوئية ناعمة تتفاعل مع الإدخال */}
        <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-70 md:w-125 h-70 md:h-125 rounded-full blur-[80px] md:blur-[120px] transition-all duration-1000 ${isDetected ? 'bg-gold/20' : 'bg-slate-100'}`} />
      </div>

      <motion.div 
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative z-10 w-full max-w-90 md:max-w-105 h-fit"
      >
        {/* Main Card - Navy & Gold Theme */}
        <div className="relative bg-navy p-6 md:p-10 rounded-[1.8rem] md:rounded-[2.5rem] border border-white/5 backdrop-blur-[30px] shadow-2xl overflow-hidden group transition-all duration-500">
          
          {/* Scanning Line */}
          <AnimatePresence>
            {isDetected && (
              <motion.div 
                initial={{ top: "-10%" }}
                animate={{ top: "110%" }}
                transition={{ duration: 2.5, repeat: Infinity, ease: "linear" }}
                className="absolute left-0 right-0 h-px bg-linear-to-r from-transparent via-gold/50 to-transparent z-20 pointer-events-none"
              />
            )}
          </AnimatePresence>

          {/* Header Section */}
          <div className="text-center mb-6 md:mb-8 relative">
            <motion.div 
              animate={isDetected ? { scale: [1, 1.05, 1] } : {}}
              transition={{ repeat: Infinity, duration: 4 }}
              className="w-14 h-14 md:w-20 md:h-20 bg-white/3 border border-white/10 rounded-2xl flex items-center justify-center mx-auto mb-4 md:mb-5 relative overflow-hidden shadow-2xl"
            >
              <div className={`absolute inset-0 transition-opacity duration-700 ${isDetected ? 'opacity-100' : 'opacity-0'} bg-gold/10`} />
              <ShieldCheck className={isDetected ? "text-gold drop-shadow-[0_0_15px_rgba(212,175,55,0.6)]" : "text-white/30"} size={28} />
            </motion.div>
            
            <h1 className="text-xl md:text-3xl font-black text-white tracking-tighter uppercase italic">
              Login <span className="text-gold">now</span>
            </h1>
          </div>

          <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-4 md:space-y-5">
            
            {/* ID Input */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center px-1">
                <label className="text-[8px] md:text-[9px] font-black text-white/40 uppercase tracking-[0.2em] flex items-center gap-2">
                  <Cpu size={10} /> Identity 
                </label>
                {isDetected && <span className="text-[8px] font-black text-gold animate-pulse tracking-widest uppercase">Verified</span>}
              </div>
              
              <div className="relative group/input">
                <User className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors duration-300 ${isDetected ? 'text-gold' : 'text-white/20'}`} size={16} />
                <input 
                  name="studentId"
                  onChange={handleIdChange}
                  autoComplete="off"
                  aria-invalid={Boolean(fieldErrors.studentId) || undefined}
                  className="w-full bg-white/2 border border-white/10 rounded-xl md:rounded-2xl pl-12 pr-6 py-4 md:py-5 text-white text-sm focus:border-gold/40 focus:bg-white/5 transition-all outline-none placeholder:text-white/10 uppercase font-black tracking-widest"
                  placeholder="BA-XXXX-XXX"
                />
              </div>
              {fieldErrors.studentId && <p role="alert" className="text-xs text-red-400 px-1">{fieldErrors.studentId}</p>}
            </div>

            {/* Password Input */}
            <div className="space-y-1.5">
              <label className="text-[8px] md:text-[9px] font-black text-white/40 uppercase tracking-[0.2em] px-1">Access Key</label>
              <div className="relative group/input">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20 group-focus-within/input:text-gold transition-colors" size={16} />
                <input 
                  name="accessCode" 
                  type="password"
                  onChange={() => { if (fieldErrors.accessCode) setFieldErrors((prev) => ({ ...prev, accessCode: undefined })); }}
                  aria-invalid={Boolean(fieldErrors.accessCode) || undefined}
                  className="w-full bg-white/2 border border-white/10 rounded-xl md:rounded-2xl pl-12 pr-6 py-4 md:py-5 text-white text-sm focus:border-gold/40 focus:bg-white/5 transition-all outline-none placeholder:text-white/10 font-bold"
                  placeholder="••••••••••••"
                />
              </div>
              {fieldErrors.accessCode && <p role="alert" className="text-xs text-red-400 px-1">{fieldErrors.accessCode}</p>}
            </div>

            {/* Error Message */}
            <AnimatePresence mode="popLayout">
              {state?.error && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="bg-red-500/10 border border-red-500/20 py-3 rounded-xl px-4 flex items-center gap-3 overflow-hidden"
                >
                  <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
                  <p className="text-red-400 text-[9px] md:text-[10px] font-black uppercase tracking-widest">
                    {state.error}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Login Button */}
            <motion.button
              whileTap={{ scale: 0.98 }}
              disabled={isPending}
              className="group relative w-full py-4 md:py-5 bg-gold text-navy font-black uppercase tracking-[0.3em] text-[10px] md:text-[11px] rounded-xl md:rounded-2xl shadow-xl shadow-gold/10 overflow-hidden flex items-center justify-center gap-3 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="animate-spin" size={18} />
              ) : (
                <>
                  <Fingerprint size={18} />
                  <span>login in</span>
                </>
              )}
              <div className="absolute inset-0 bg-white/20 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-700 skew-x-[45deg]" />
            </motion.button>
          </form>

          {/* Footer Actions */}
          <div className="mt-6 md:mt-8 pt-5 border-t border-white/5 space-y-4">
            <Link 
              href="/forgot-access" 
              className="text-[8px] md:text-[9px] text-white/30 hover:text-gold transition-colors uppercase font-black tracking-[0.2em] block text-center"
            >
              forget password ?
            </Link>

            <Link href="/register" className="block">
              <motion.div
                whileTap={{ scale: 0.98 }}
                className="w-full py-3 border border-white/5 rounded-xl flex items-center justify-center gap-3 bg-white/5 hover:bg-white/8 transition-all"
              >
                <UserPlus size={14} className="text-gold/50" />
                <span className="text-[9px] md:text-[10px] font-black text-white/60 uppercase tracking-widest">
                   New Student
                </span>
              </motion.div>
            </Link>
          </div>
        </div>
      </motion.div>
    </main>
  );
}