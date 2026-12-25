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
    student_id: string | null;
    student_name: string;
    card_code: string;
    validity_end: string | null;
    member_since: string | null;
    holder_institution: string | null;
    programme: string | null;
    photo_url: string | null;
    previous_code: string | null;
    code_changed_by: string | null;
    code_changed_by_role: string | null;
    code_changed_at: string | null;
    code_change_history: { previousCode: string; newCode: string; changedByRole: string; changedAt: string | null }[] | null;
    edit_history: { changedByRole: string; changedAt: string; changes: Record<string, { from: unknown; to: unknown }> }[] | null;
    revoked_at: string | null;
    archived_at: string | null;
  }[] = [];
  try {
    cards = await sql`
      SELECT mc.id::text AS id,
             mc.student_id::text AS student_id,
             COALESCE(s.name, mc.holder_name, 'Unknown holder') AS student_name,
             mc.card_code,
             mc.validity_end::text AS validity_end,
             mc.member_since::text AS member_since,
             mc.holder_institution,
             mc.programme,
             mc.photo_url, mc.previous_code, mc.code_changed_by, mc.code_changed_by_role,
             mc.code_changed_at::text AS code_changed_at,
             mc.code_change_history, mc.edit_history,
             mc.revoked_at::text AS revoked_at,
             mc.archived_at::text AS archived_at
      FROM public.membership_cards mc
      LEFT JOIN public.students s ON s.id = mc.student_id
      ORDER BY mc.issued_at DESC
    ` as unknown as typeof cards;
  } catch {
    try {
      cards = await sql`
        SELECT mc.id::text AS id, mc.student_id::text AS student_id, s.name AS student_name, mc.card_code,
               mc.validity_end::text AS validity_end, NULL::text AS member_since,
               NULL::text AS holder_institution, NULL::text AS programme, NULL::text AS photo_url,
               NULL::text AS previous_code, NULL::text AS code_changed_by,
               NULL::text AS code_changed_by_role, NULL::text AS code_changed_at,
               NULL::jsonb AS code_change_history, NULL::jsonb AS edit_history,
               mc.revoked_at::text AS revoked_at,
               NULL::text AS archived_at
        FROM public.membership_cards mc
        JOIN public.students s ON s.id = mc.student_id
        ORDER BY mc.issued_at DESC
      ` as unknown as typeof cards;
    } catch {}
  }
  return <AppShell current="membership-cards"><MembershipCardsAdmin cards={cards} /></AppShell>;
}
