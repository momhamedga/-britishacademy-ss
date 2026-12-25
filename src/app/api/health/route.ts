import { NextResponse } from "next/server";
import { checkRequiredEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const missing = checkRequiredEnv();
  if (missing.length > 0) {
    return NextResponse.json(
      { ok: false, missing, db: "down" },
      { status: 503 }
    );
  }

  try {
    const { sql } = await import("@/lib/db");
    await sql`SELECT 1`;
    try {
      await sql`
        SELECT holder_name, edit_history, archived_at
        FROM public.certificates
        LIMIT 0
      `;
      await sql`
        SELECT holder_name, edit_history, archived_at
        FROM public.membership_cards
        LIMIT 0
      `;
    } catch (schemaErr) {
      const code = typeof schemaErr === "object" && schemaErr !== null && "code" in schemaErr
        ? String((schemaErr as { code?: unknown }).code ?? "")
        : "";
      if (code === "42703" || code === "42P01") {
        console.error("Health check schema error: required credential migrations are missing. Run npm run db:migrate.", schemaErr);
        return NextResponse.json(
          { ok: false, missing: [], db: "up", migrations: "missing", error: "The database is missing required credential migrations. Run npm run db:migrate and try again." },
          { status: 503 }
        );
      }
      throw schemaErr;
    }
    return NextResponse.json({ ok: true, db: "up", migrations: "ok" }, { status: 200 });
  } catch (err) {
    console.error("Health check DB error:", err);
    return NextResponse.json(
      { ok: false, missing: [], db: "down" },
      { status: 503 }
    );
  }
}
