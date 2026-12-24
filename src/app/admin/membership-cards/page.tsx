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
    revoked_at: string | null;
  }[] = [];
  try {
    cards = await sql`
      SELECT mc.id::text AS id, s.name AS student_name, mc.card_code,
             mc.validity_end, mc.revoked_at
      FROM public.membership_cards mc
      JOIN public.students s ON s.id = mc.student_id
      ORDER BY mc.issued_at DESC
    ` as unknown as typeof cards;
  } catch {}
  return <AppShell current="membership-cards"><MembershipCardsAdmin cards={cards} /></AppShell>;
}
