import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";

export const dynamic = "force-dynamic";

const StudentQuerySchema = z.string().trim().min(2).max(64);
const MAX_CONCURRENT_SEARCHES = 10;
let activeSearches = 0;

export async function GET(request: NextRequest) {
  const reqStartedAt = Date.now();
  if (!(await isAdminAuthorized())) {
    return NextResponse.json({ success: false, data: [] }, { status: 401 });
  }

  const rawQuery = request.nextUrl.searchParams.get("q") ?? "";
  const parsed = StudentQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return NextResponse.json({ success: false, data: [] }, { status: 400 });
  }

  if (activeSearches >= MAX_CONCURRENT_SEARCHES) {
    console.warn("STUDENT_SEARCH_BUSY", { activeSearches });
    return NextResponse.json(
      { success: false, data: [], error: "Search is busy. Please try again." },
      { status: 429 }
    );
  }

  activeSearches += 1;
  const dbStartedAt = Date.now();
  try {
    const pattern = `%${parsed.data.toLowerCase()}%`;
    const rows = await sql`
      SELECT id::text AS id, student_id, name, email
      FROM public.students
      WHERE lower(student_id) LIKE ${pattern}
         OR lower(name) LIKE ${pattern}
         OR lower(email) LIKE ${pattern}
      ORDER BY lower(name) ASC
      LIMIT 20
    `;
    console.log("STUDENT_SEARCH_TIMING", {
      queryLength: parsed.data.length,
      rows: rows.length,
      dbMs: Date.now() - dbStartedAt,
      totalMs: Date.now() - reqStartedAt,
      activeSearches,
    });
    return NextResponse.json(
      { success: true, data: rows },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("STUDENT_SEARCH_FAILED", {
      dbMs: Date.now() - dbStartedAt,
      activeSearches,
      error,
    });
    return NextResponse.json({ success: false, data: [] }, { status: 500 });
  } finally {
    activeSearches = Math.max(0, activeSearches - 1);
  }
}
