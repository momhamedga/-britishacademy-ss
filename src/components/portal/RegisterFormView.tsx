"use client";
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { User, Lock, Mail, Shield } from 'lucide-react';
import IdentityInput from './IdentityInput';
import SubmitButton from './SubmitButton';

interface RegisterFormViewProps {
  formAction: (payload: FormData) => void;
  isPending: boolean;
  state: { error?: string } | null;
  callbackUrl: string;
}

export default function RegisterFormView({ formAction, isPending, state, callbackUrl }: RegisterFormViewProps) {
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string }>({});

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const next: { name?: string; email?: string; password?: string } = {};
    if (!name) next.name = "Enter your full name.";
    if (!email) next.email = "Enter your email address.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = "Enter a valid email address.";
    if (!password) next.password = "Enter a password.";
    setFieldErrors(next);
    if (Object.keys(next).length > 0) {
      event.preventDefault();
    }
  };

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-4 md:space-y-5">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />

      {/* Name Input */}
      <div className="space-y-1.5 group">
        <label className="text-[8px] font-black text-white/40 uppercase tracking-widest ml-2 flex items-center gap-2 italic">
          <User size={10} /> Legal Name
        </label>
        <input 
          name="name" placeholder="Full Personnel Name"
          onChange={() => { if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined })); }}
          aria-invalid={Boolean(fieldErrors.name) || undefined}
          className="w-full bg-white/2 border border-white/10 rounded-xl md:rounded-2xl px-5 py-3.5 md:py-4 text-white text-sm outline-none focus:border-gold/40 transition-all font-bold italic placeholder:text-white/10" 
        />
        {fieldErrors.name && <p role="alert" className="text-xs text-red-400 px-2">{fieldErrors.name}</p>}
      </div>

      {/* Email Input */}
      <div className="space-y-1.5 group">
        <label className="text-[8px] font-black text-white/40 uppercase tracking-widest ml-2 flex items-center gap-2 italic">
          <Mail size={10} /> Email Address
        </label>
        <input 
          name="email" type="email" placeholder="pilot@british-academy.ae"
          onChange={() => { if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined })); }}
          aria-invalid={Boolean(fieldErrors.email) || undefined}
          className="w-full bg-white/2 border border-white/10 rounded-xl md:rounded-2xl px-5 py-3.5 md:py-4 text-white text-sm outline-none focus:border-gold/40 transition-all font-bold italic placeholder:text-white/10" 
        />
        {fieldErrors.email && <p role="alert" className="text-xs text-red-400 px-2">{fieldErrors.email}</p>}
      </div>

      {/* Grid Inputs: Identity & Password */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5">
        <IdentityInput isPending={isPending} />
        <div className="space-y-1.5">
          <label className="text-[8px] font-black text-white/40 uppercase tracking-widest ml-2 flex items-center gap-2 italic">
            <Lock size={10} /> Access Cipher
          </label>
          <input 
            name="password" type="password" placeholder="••••••••"
            onChange={() => { if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined })); }}
            aria-invalid={Boolean(fieldErrors.password) || undefined}
            className="w-full bg-white/2 border border-white/10 rounded-xl md:rounded-2xl px-5 py-3.5 md:py-4 text-white text-sm outline-none focus:border-gold/40 transition-all font-bold placeholder:text-white/10" 
          />
          {fieldErrors.password && <p role="alert" className="text-xs text-red-400 px-2">{fieldErrors.password}</p>}
        </div>
      </div>

      <AnimatePresence mode="popLayout">
        {state?.error && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
            className="bg-red-500/10 border border-red-500/20 py-3 rounded-xl flex items-center justify-center gap-2">
            <Shield size={12} className="text-red-400" />
            <p className="text-red-400 text-[9px] font-black uppercase italic tracking-wider">{state.error}</p>
          </motion.div>
        )}
      </AnimatePresence>

      <SubmitButton isPending={isPending} />
    </form>
  );
}