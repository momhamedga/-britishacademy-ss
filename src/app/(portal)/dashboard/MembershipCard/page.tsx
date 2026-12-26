// 🎯 التكتيك النووي لإجبار Next.js على الرندرة الديناميكية ومنع كراش الـ Build بسبب الكوكيز
export const dynamic = "force-dynamic";

import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { getCurrentStudentId } from "@/lib/session";
import { buildSignedBlobUrl } from "@/lib/private-blob";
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
      photo_url?: string | null;
      validity_end?: string | null;
      member_since?: string | null;
      issued_at?: string | Date | null;
      revoked_at?: string | Date | null;
    };
    let card: StudentCard | null = null;
    try {
      const cardQuery = buildStudentMembershipCardQuery(studentId);
      const cardRows = await sql.query(cardQuery.text, cardQuery.params);
      const selectedCard = cardRows[0] as unknown as StudentCard | undefined;
      card = selectedCard
        ? { ...selectedCard, card_url: selectedCard.revoked_at ? null : selectedCard.card_url }
        : null;
    } catch {
      try {
        const legacyRows = await sql`
          SELECT card_code, card_url, validity_end, issued_at, revoked_at
          FROM public.membership_cards
          WHERE student_id = ${studentId}::uuid
          ORDER BY issued_at DESC
          LIMIT 1
        `;
        const selectedCard = legacyRows[0] as unknown as StudentCard | undefined;
        card = selectedCard
          ? { ...selectedCard, card_url: selectedCard.revoked_at ? null : selectedCard.card_url }
          : null;
      } catch {}
    }
    return {
      ...(rows[0] as unknown as MembershipProfile),
      membership_card_url: card?.revoked_at
        ? undefined
        : (buildSignedBlobUrl(rows[0].membership_card_url as string | undefined) ?? undefined),
      card: card
        ? {
            ...card,
            card_url: card.card_url ? buildSignedBlobUrl(card.card_url) : null,
            photo_url: card.photo_url ? buildSignedBlobUrl(card.photo_url) : null,
          }
        : null,
    } as MembershipProfile & { card: typeof card };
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