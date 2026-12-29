import PortalHeader from "@/components/portal/header";
import ProgressCard from "@/components/portal/ProgressCard";
import StatsGrid from "@/components/portal/StatsGrid";
import { sql } from "@/lib/db";
import { BookOpen, ShieldCheck } from 'lucide-react';
import { getCurrentStudentId } from "@/lib/session";
import Link from "next/link";

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const studentId = await getCurrentStudentId();

  if (!studentId) return null;

  const studentCheck = await sql`
    SELECT id, name, rank FROM public.students
    WHERE id = ${studentId}::uuid
    LIMIT 1
  `;

  if (studentCheck.length === 0) {
    return (
      <div className="p-5 text-center bg-navy rounded-xl border border-white/5 font-mono text-[10px] text-slate-500 uppercase tracking-widest">
        Account not found.
      </div>
    );
  }

  const realStudentUuid = studentCheck[0].id;
  const student = studentCheck[0];

  const [coursesCountRes, avgProgressRes] = await Promise.all([
    sql`SELECT COUNT(*) as total FROM public.student_courses WHERE student_id = ${realStudentUuid}::uuid`,
    sql`SELECT AVG(progress) as average FROM public.student_courses WHERE student_id = ${realStudentUuid}::uuid`
  ]);
  let certificateCount = 0;
  let membershipCardAvailable = false;
  try {
    const [certificateRows, cardRows] = await Promise.all([
      sql`SELECT COUNT(*) AS total FROM public.certificates WHERE student_id = ${realStudentUuid}::uuid AND revoked_at IS NULL`,
      sql`SELECT id FROM public.membership_cards WHERE student_id = ${realStudentUuid}::uuid AND revoked_at IS NULL LIMIT 1`,
    ]);
    certificateCount = parseInt(certificateRows[0]?.total || "0");
    membershipCardAvailable = cardRows.length > 0;
  } catch {}

  const activeCourses = parseInt(coursesCountRes[0]?.total || "0");
  const overallProgress = Math.round(Number(avgProgressRes[0]?.average) || 0);

  return (
    /* تم ضغط مسافات الـ space-y لـ space-y-5 لمنع الفجوات العملاقة والتمدد الرأسي */
    <div className="space-y-5 md:space-y-6 animate-in fade-in duration-500 w-full max-w-5xl mx-auto">
      
      {/* 1️⃣ Portal Strategic Header */}
      <PortalHeader 
        studentName={student?.name || "Initializing..."} 
        studentRank={student?.rank || "SECURE"} 
      />

      {/* 2️⃣ Progress Card - Ultra Compact Frame */}
      <div className="relative group w-full">
        <div className="absolute -inset-0.5 bg-linear-to-r from-gold/5 to-transparent rounded-xl blur-lg opacity-10 pointer-events-none" />
        <ProgressCard progress={overallProgress} />
      </div>

      {/* 3️⃣ Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full min-w-0">
        <StatsGrid 
          label="Enrolled courses" 
          value={String(activeCourses)} 
          icon={<BookOpen size={16} className="text-gold/80" />} 
          description="Active enrolments"
        />
        {student?.rank && (
          <StatsGrid 
            label="Rank" 
            value={student.rank} 
            icon={<ShieldCheck size={16} className="text-gold/80" />} 
            description="Student standing"
          />
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
        <Link href="/dashboard/certificates" className="border border-white/3 bg-navy rounded-xl p-4 hover:border-gold/30 transition-colors">
          <p className="text-[9px] font-black uppercase tracking-widest text-gold/60">Certificates</p>
          <p className="mt-1 text-xl font-black text-white">{certificateCount}</p>
        </Link>
        <Link href="/dashboard/MembershipCard" className="border border-white/3 bg-navy rounded-xl p-4 hover:border-gold/30 transition-colors">
          <p className="text-[9px] font-black uppercase tracking-widest text-gold/60">Membership card</p>
          <p className="mt-1 text-sm font-black text-white">{membershipCardAvailable ? "Available" : "Not issued"}</p>
        </Link>
      </div>

    </div>
  );
}