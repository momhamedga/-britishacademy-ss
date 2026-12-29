"use client";
import { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send, Loader2, CheckCircle2, AlertCircle, ShieldCheck, User, Mail, MessageSquare, type LucideIcon } from 'lucide-react';
import { CONTACT_SUBJECTS } from '@/lib/constants';
import { sendContactEmail } from '@/actions/contact';
import Select from '@/components/admin/ui/Select';

type ContactFieldErrors = {
  user_name?: string;
  user_email?: string;
  subject?: string;
  message?: string;
};

export default function ContactForm() {
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedSubject, setSelectedSubject] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ContactFieldErrors>({});
  const formRef = useRef<HTMLFormElement>(null);

  const validateFormData = (formData: FormData): ContactFieldErrors => {
    const errors: ContactFieldErrors = {};
    const name = String(formData.get("user_name") ?? "").trim();
    const email = String(formData.get("user_email") ?? "").trim();
    const message = String(formData.get("message") ?? "").trim();
    if (!name) errors.user_name = "Enter your full name.";
    if (!email) errors.user_email = "Enter your email address.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.user_email = "Enter a valid email address.";
    if (!selectedSubject) errors.subject = "Select an enquiry type.";
    if (!message) errors.message = "Enter your message.";
    return errors;
  };

  async function handleAction(formData: FormData) {
    const errors = validateFormData(formData);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setStatus('idle');
      setErrorMessage("");
      return;
    }

    formData.set("subject", selectedSubject);
    setStatus('loading');
    setErrorMessage("");

    try {
      const result = await sendContactEmail(formData);

      if (result.success) {
        setStatus('success');
        formRef.current?.reset();
        setSelectedSubject("");
        setFieldErrors({});
      } else {
        setStatus('error');
        setErrorMessage(result.message || "Transmission failed");
      }
    } catch {
      setStatus('error');
      setErrorMessage("System error occurred");
    } finally {
      setTimeout(() => {
        setStatus((current) => {
          if (current !== 'loading') {
            setErrorMessage("");
            return 'idle';
          }
          return current;
        });
      }, 5000);
    }
  }

  return (
    <div className="w-full max-w-full min-w-0 relative overflow-x-clip">
      {/* Error Tooltip */}
      <AnimatePresence>
        {status === 'error' && errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute -top-14 left-0 right-0 flex justify-center z-50 px-4"
          >
            <div role="alert" className="bg-red-600 text-white text-xs font-semibold px-5 py-2.5 rounded-full flex items-center gap-2.5 shadow-[0_15px_30px_rgba(239,68,68,0.2)]">
              <AlertCircle size={15} /> {errorMessage}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* DESKTOP VERSION */}
      <div className="hidden lg:block relative p-12 rounded-[3rem] bg-white border border-navy/5 shadow-2xl overflow-visible group">
        <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
          <ShieldCheck size={120} className="text-navy" />
        </div>

        <FormHeader title="send us a message" />

        <form action={handleAction} ref={formRef} noValidate className="space-y-8 relative z-10">
          <div className="grid grid-cols-2 gap-6">
            <InputGroup
              icon={User}
              label="full name"
              name="user_name"
              placeholder="EX: JOHN DOE"
              error={fieldErrors.user_name}
              onChange={() => { if (fieldErrors.user_name) setFieldErrors((p) => ({ ...p, user_name: undefined })); }}
            />
            <InputGroup
              icon={Mail}
              label="email address"
              name="user_email"
              type="email"
              placeholder="EMAIL@DOMAIN.COM"
              error={fieldErrors.user_email}
              onChange={() => { if (fieldErrors.user_email) setFieldErrors((p) => ({ ...p, user_email: undefined })); }}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="contact-subject-desktop" className="text-[10px] font-black text-navy/40 uppercase tracking-[0.3em] ml-1">Objective</label>
            <Select
              id="contact-subject-desktop"
              name="subject"
              value={selectedSubject}
              hasError={Boolean(fieldErrors.subject)}
              onChange={(e) => {
                setSelectedSubject(e.target.value);
                if (fieldErrors.subject) setFieldErrors((p) => ({ ...p, subject: undefined }));
              }}
            >
              <option value="">Select enquiry type</option>
              {CONTACT_SUBJECTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </Select>
            {fieldErrors.subject && <p role="alert" className="text-xs text-red-600 ml-1">{fieldErrors.subject}</p>}
          </div>

          <div className="space-y-3">
            <label htmlFor="contact-message-desktop" className="text-[10px] font-black text-navy/40 uppercase tracking-[0.3em] ml-1">message</label>
            <textarea
              id="contact-message-desktop"
              name="message"
              rows={4}
              aria-invalid={Boolean(fieldErrors.message) || undefined}
              onChange={() => { if (fieldErrors.message) setFieldErrors((p) => ({ ...p, message: undefined })); }}
              className={`w-full bg-[oklch(99%_0.01_260)] border ${fieldErrors.message ? 'border-red-500' : 'border-navy/10'} rounded-2xl px-6 py-5 text-[13px] font-bold text-navy outline-none focus:border-[#D4AF37] transition-all resize-none`}
              placeholder="HOW CAN WE ASSIST YOUR OPERATIONS?"
            />
            {fieldErrors.message && <p role="alert" className="text-xs text-red-600 ml-1">{fieldErrors.message}</p>}
          </div>

          <SubmitButton status={status} />
        </form>
      </div>

      {/* MOBILE VERSION */}
      <div className="lg:hidden bg-white rounded-[2.5rem] p-6 sm:p-8 shadow-xl border border-navy/5 relative overflow-x-clip w-full max-w-full min-w-0">
        <AnimatePresence mode="wait">
          {status === 'success' ? (
            <motion.div
              key="success-screen"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="py-20 flex flex-col items-center text-center space-y-6"
            >
              <div className="size-24 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500 ring-8 ring-emerald-500/5">
                <CheckCircle2 size={48} strokeWidth={1.5} />
              </div>
              <div className="space-y-2">
                <h3 className="text-2xl font-black text-navy uppercase italic">Transmission Received</h3>
                <p className="text-[10px] font-bold text-navy/40 uppercase tracking-widest leading-loose"> Our team will respond <br /> within 24 business hours. </p>
              </div>
            </motion.div>
          ) : (
            <motion.div key="form-screen" exit={{ opacity: 0, y: -20 }}>
              <div className="flex items-center gap-4 mb-10">
                <div className="size-10 rounded-xl bg-navy flex items-center justify-center text-[#D4AF37]">
                  <MessageSquare size={18} />
                </div>
                <h2 className="text-xs font-black text-navy uppercase tracking-[0.4em]">send message</h2>
              </div>

              <form action={handleAction} ref={formRef} noValidate className="space-y-6">
                <MobileInput
                  label="full name"
                  name="user_name"
                  placeholder="YOUR NAME"
                  error={fieldErrors.user_name}
                  onChange={() => { if (fieldErrors.user_name) setFieldErrors((p) => ({ ...p, user_name: undefined })); }}
                />
                <MobileInput
                  label="email address"
                  name="user_email"
                  type="email"
                  placeholder="EMAIL ADDRESS"
                  error={fieldErrors.user_email}
                  onChange={() => { if (fieldErrors.user_email) setFieldErrors((p) => ({ ...p, user_email: undefined })); }}
                />

                <div className="space-y-2">
                  <label htmlFor="contact-subject-mobile" className="text-[9px] font-black text-navy/30 uppercase tracking-widest ml-1">Objective</label>
                  <Select
                    id="contact-subject-mobile"
                    name="subject"
                    value={selectedSubject}
                    hasError={Boolean(fieldErrors.subject)}
                    onChange={(e) => {
                      setSelectedSubject(e.target.value);
                      if (fieldErrors.subject) setFieldErrors((p) => ({ ...p, subject: undefined }));
                    }}
                  >
                    <option value="">Select enquiry type</option>
                    {CONTACT_SUBJECTS.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </Select>
                  {fieldErrors.subject && <p role="alert" className="text-xs text-red-600 ml-1">{fieldErrors.subject}</p>}
                </div>

                <div className="space-y-2">
                  <textarea
                    name="message"
                    rows={3}
                    aria-invalid={Boolean(fieldErrors.message) || undefined}
                    onChange={() => { if (fieldErrors.message) setFieldErrors((p) => ({ ...p, message: undefined })); }}
                    className={`w-full bg-navy/3 ${fieldErrors.message ? 'border border-red-500' : 'border-none'} rounded-2xl px-5 py-5 text-xs font-bold text-navy outline-none resize-none`}
                    placeholder="HOW CAN WE ASSIST?"
                  />
                  {fieldErrors.message && <p role="alert" className="text-xs text-red-600 ml-1">{fieldErrors.message}</p>}
                </div>

                <SubmitButton status={status} isMobile />
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

const FormHeader = ({ title }: { title: string }) => (
  <div className="flex items-center gap-4 mb-10 pb-6 border-b border-navy/5">
    <div className="size-3 bg-[#D4AF37] rounded-full animate-pulse shadow-[0_0_15px_rgba(212,175,55,0.5)]" />
    <h2 className="text-navy font-black text-[11px] uppercase tracking-[0.5em]">{title}</h2>
  </div>
);

interface InputGroupProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  icon: LucideIcon;
  error?: string;
}

const InputGroup = ({ label, icon: Icon, error, ...props }: InputGroupProps) => (
  <div className="space-y-3 group/input">
    <label className="text-[10px] font-black text-navy/40 uppercase tracking-[0.3em] ml-1 transition-colors group-focus-within/input:text-[#D4AF37]">{label}</label>
    <div className="relative">
      <input
        {...props}
        aria-invalid={Boolean(error) || undefined}
        className={`w-full h-16 bg-[oklch(99%_0.01_260)] border ${error ? 'border-red-500' : 'border-navy/10'} rounded-2xl px-14 text-[13px] font-bold text-navy outline-none focus:border-[#D4AF37] transition-all placeholder:text-navy/20`}
      />
      <div className="absolute left-5 top-1/2 -translate-y-1/2 text-navy/20 group-focus-within/input:text-[#D4AF37] transition-colors">
        <Icon size={18} strokeWidth={1.5} />
      </div>
    </div>
    {error && <p role="alert" className="text-xs text-red-600 ml-1">{error}</p>}
  </div>
);

const MobileInput = ({ label, error, ...props }: { label: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <div className="space-y-2">
    <label className="text-[9px] font-black text-navy/30 uppercase tracking-widest ml-1">{label}</label>
    <input
      {...props}
      aria-invalid={Boolean(error) || undefined}
      className={`w-full h-14 bg-navy/3 ${error ? 'border border-red-500' : 'border-none'} rounded-2xl px-5 text-xs font-bold text-navy outline-none`}
    />
    {error && <p role="alert" className="text-xs text-red-600 ml-1">{error}</p>}
  </div>
);

const SubmitButton = ({ status, isMobile = false }: { status: string; isMobile?: boolean }) => (
  <motion.button
    whileTap={{ scale: 0.97 }}
    disabled={status === 'loading'}
    className={`w-full ${isMobile ? 'h-16 rounded-[1.8rem]' : 'h-18 rounded-2xl'} flex items-center justify-center gap-4 transition-all duration-500 shadow-xl ${
      status === 'success' ? 'bg-emerald-500 shadow-emerald-500/20' : 'bg-navy shadow-navy/20'
    }`}
  >
    {status === 'loading' ? (
      <Loader2 className="animate-spin text-[#D4AF37]" size={24} />
    ) : status === 'success' ? (
      <CheckCircle2 className="text-white" size={24} />
    ) : (
      <>
        <span className="text-[#D4AF37] font-black uppercase tracking-[0.5em] text-[11px]">Initiate Transmission</span>
        <Send size={16} className="text-[#D4AF37] -rotate-12 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" />
      </>
    )}
  </motion.button>
);
