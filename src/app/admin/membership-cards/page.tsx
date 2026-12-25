import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import AppShell from "@/components/admin/shell/AppShell";
import { MembershipCardsAdmin } from "@/components/admin/CredentialAdmin";

export const dynamic = "force-dynamic";

export default async function MembershipCardsAdminPage() {
  if (!(await isAdminAuthorized())) redirect("/admin/login");
  let cards: {
    id: string;
    student_name: string;
    card_code: string;
    validity_end: string | null;
    member_since: string | null;
    holder_institution: string | null;
    photo_url: string | null;
    previous_code: string | null;
    code_changed_by: string | null;
    code_changed_at: string | null;
    revoked_at: string | null;
  }[] = [];
  try {
    cards = await sql`
      SELECT mc.id::text AS id,
             COALESCE(s.name, mc.holder_name, 'Unknown holder') AS student_name,
             mc.card_code, mc.validity_end, mc.member_since, mc.holder_institution,
             mc.photo_url, mc.previous_code, mc.code_changed_by, mc.code_changed_at,
             mc.revoked_at
      FROM public.membership_cards mc
      LEFT JOIN public.students s ON s.id = mc.student_id
      ORDER BY mc.issued_at DESC
    ` as unknown as typeof cards;
  } catch {
    try {
      cards = await sql`
        SELECT mc.id::text AS id, s.name AS student_name, mc.card_code,
               mc.validity_end, NULL::date AS member_since,
               NULL::text AS holder_institution, NULL::text AS photo_url,
               NULL::text AS previous_code, NULL::text AS code_changed_by,
               NULL::timestamptz AS code_changed_at, mc.revoked_at
        FROM public.membership_cards mc
        JOIN public.students s ON s.id = mc.student_id
        ORDER BY mc.issued_at DESC
      ` as unknown as typeof cards;
    } catch {}
  }
  return <AppShell current="membership-cards"><MembershipCardsAdmin cards={cards} /></AppShell>;
}
