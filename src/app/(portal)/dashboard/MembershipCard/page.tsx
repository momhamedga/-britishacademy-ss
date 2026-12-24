// 🎯 التكتيك النووي لإجبار Next.js على الرندرة الديناميكية ومنع كراش الـ Build بسبب الكوكيز
export const dynamic = "force-dynamic";

import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { getCurrentStudentId } from "@/lib/session";
import { buildStudentProfileQuery } from "@/lib/student-queries";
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

    return rows.length > 0 ? (rows[0] as unknown as MembershipProfile) : null;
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