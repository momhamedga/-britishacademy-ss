// 🎯 التكتيك النووي لإجبار Next.js على الرندرة الديناميكية ومنع كراش الـ Build بسبب الكوكيز
export const dynamic = "force-dynamic";

import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { getCurrentStudentId } from "@/lib/session";
import { buildStudentMembershipCardQuery, buildStudentProfileQuery } from "@/lib/student-queries";
import MembershipCardClient, { type MembershipProfile } from "./MembershipCardClient";

/**
 * 🛰️ Server-side identity fetch for maximum performance
 */
async function getMembershipProfileData() {
  try {
    const studentId = await getCurrentStudentId();
    if (!studentId) return null;

    const query = buildStudentProfileQuery(studentId);
    const rows = await sql.query(query.text, query.params);

    if (rows.length === 0) return null;
    type StudentCard = {
      card_code: string;
      card_url?: string | null;
      validity_end?: string | null;
      issued_at?: string | Date | null;
      revoked_at?: string | Date | null;
    };
    let card: StudentCard | null = null;
    try {
      const cardQuery = buildStudentMembershipCardQuery(studentId);
      const cardRows = await sql.query(cardQuery.text, cardQuery.params);
      card = (cardRows[0] as unknown as StudentCard) ?? null;
    } catch {}
    return { ...(rows[0] as unknown as MembershipProfile), card } as MembershipProfile & { card: typeof card };
  } catch (error) {
    console.error("🔴 Server Membership Fetch Failed:", error);
    return null;
  }
}

export default async function MembershipCardPage() {
  const profileData = await getMembershipProfileData();
  
  if (!profileData) notFound();

  return (
    <main className=" max-w-5xl mx-auto text-white py-6 px-4">
      {/* تمرير الداتا الجاهزة والمكتملة فوراً */}
      <MembershipCardClient profile={profileData} />
    </main>
  );
}