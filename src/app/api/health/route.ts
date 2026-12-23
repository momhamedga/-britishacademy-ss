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
    return NextResponse.json({ ok: true, db: "up" }, { status: 200 });
  } catch (err) {
    console.error("Health check DB error:", err);
    return NextResponse.json(
      { ok: false, missing: [], db: "down" },
      { status: 503 }
    );
  }
}
