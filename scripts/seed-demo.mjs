import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes, scryptSync } from "node:crypto";
import { neon } from "@neondatabase/serverless";

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL?.trim()) {
    return process.env.DATABASE_URL.trim();
  }
  const envPath = resolve(".env.local");
  if (existsSync(envPath)) {
    const content = readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      if (key !== "DATABASE_URL") continue;
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (val) return val;
    }
  }
  return "";
}

function hashDemoPassword(raw) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(raw, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

const ifEnabled = process.argv.includes("--if-enabled");
const demoSeedFlag = process.env.DEMO_SEED?.trim() ?? "";

if (ifEnabled && !demoSeedFlag) {
  console.log("db:seed-demo skipped (DEMO_SEED is not set).");
  process.exit(0);
}

if (process.env.VERCEL_ENV === "production") {
  console.error("db:seed-demo refused: VERCEL_ENV is production. Demo data must never be seeded into production.");
  process.exit(1);
}

const databaseUrl = loadDatabaseUrl();
if (!databaseUrl) {
  if (ifEnabled) {
    console.log("db:seed-demo skipped (DATABASE_URL is not configured).");
    process.exit(0);
  }
  console.error("db:seed-demo failed: DATABASE_URL is missing from the environment and .env.local.");
  process.exit(1);
}

const sql = neon(databaseUrl);

const demoStudents = [
  { student_id: "DEMO-STU-001", name: "[DEMO] Amina Hassan", email: "amina.hassan@demo.invalid" },
  { student_id: "DEMO-STU-002", name: "[DEMO] Daniel Clarke", email: "daniel.clarke@demo.invalid" },
  { student_id: "DEMO-STU-003", name: "[DEMO] Priya Patel", email: "priya.patel@demo.invalid" },
  { student_id: "DEMO-STU-004", name: "[DEMO] Omar Al-Mansoor", email: "omar.mansoor@demo.invalid" },
];

const studentUuidByCode = new Map();
let studentsCreated = 0;
let studentsExisting = 0;

for (const student of demoStudents) {
  const inserted = await sql`
    INSERT INTO public.students (student_id, name, email, access_code, rank, progress)
    VALUES (${student.student_id}, ${student.name}, ${student.email}, ${hashDemoPassword(`demo-${student.student_id}`)}, 'DEMO', 0)
    ON CONFLICT (student_id) DO NOTHING
    RETURNING id::text AS id
  `;
  if (inserted.length > 0 && inserted[0]?.id) {
    studentsCreated += 1;
    studentUuidByCode.set(student.student_id, String(inserted[0].id));
  } else {
    studentsExisting += 1;
    const rows = await sql`
      SELECT id::text AS id FROM public.students WHERE student_id = ${student.student_id} LIMIT 1
    `;
    if (rows[0]?.id) {
      studentUuidByCode.set(student.student_id, String(rows[0].id));
    }
  }
}

const demoCertificates = [
  {
    code: "DEMO-CERT-001",
    studentId: studentUuidByCode.get("DEMO-STU-001") ?? null,
    holderName: null,
    courseName: "[DEMO] CCTV Surveillance Level 3",
    institution: "[DEMO] British Academy Review",
    trainerName: "[DEMO] Sarah Jenkins",
    hours: 24,
    result: "Pass",
    location: "London",
    signatureName: "[DEMO] Director of Studies",
    revoked: false,
  },
  {
    code: "DEMO-CERT-002",
    studentId: studentUuidByCode.get("DEMO-STU-002") ?? null,
    holderName: null,
    courseName: "[DEMO] Close Protection Foundations",
    institution: "[DEMO] British Academy Review",
    trainerName: "[DEMO] Mark Bennett",
    hours: 40,
    result: "Merit",
    location: "Manchester",
    signatureName: "[DEMO] Director of Studies",
    revoked: true,
  },
  {
    code: "DEMO-CERT-003",
    studentId: null,
    holderName: "[DEMO] External Guest Holder",
    courseName: "[DEMO] First Aid at Work",
    institution: "[DEMO] Partner Training Centre",
    trainerName: "[DEMO] Helen Brooks",
    hours: 18,
    result: "Distinction",
    location: "Birmingham",
    signatureName: "[DEMO] Director of Studies",
    revoked: false,
  },
];

let certificatesCreated = 0;
let certificatesExisting = 0;

for (const cert of demoCertificates) {
  if (!cert.studentId && !cert.holderName) continue;
  const inserted = await sql`
    INSERT INTO public.certificates
      (student_id, holder_name, course_id, course_name, certificate_code, certificate_url,
       holder_institution, trainer_name, hours, result, location, signature_name,
       revoked_at, revoked_reason, issued_at)
    VALUES
      (${cert.studentId}::uuid, ${cert.holderName}, NULL, ${cert.courseName}, ${cert.code}, NULL,
       ${cert.institution}, ${cert.trainerName}, ${cert.hours}, ${cert.result}, ${cert.location},
       ${cert.signatureName}, ${cert.revoked ? new Date().toISOString() : null}::timestamptz,
       ${cert.revoked ? "[DEMO] Sample revoked certificate for design review" : null}, NOW())
    ON CONFLICT (certificate_code) DO NOTHING
    RETURNING id::text AS id
  `;
  if (inserted.length > 0) certificatesCreated += 1;
  else certificatesExisting += 1;
}

const demoCards = [
  {
    code: "DEMO-CARD-001",
    studentId: studentUuidByCode.get("DEMO-STU-001") ?? null,
    holderName: null,
    institution: "[DEMO] British Academy Review",
    memberSince: "2025-01-15",
    validityEnd: "2027-01-15",
    photoUrl: "/logo.webp",
    revoked: false,
  },
  {
    code: "DEMO-CARD-002",
    studentId: studentUuidByCode.get("DEMO-STU-003") ?? null,
    holderName: null,
    institution: "[DEMO] British Academy Review",
    memberSince: "2024-06-01",
    validityEnd: "2026-06-01",
    photoUrl: "/logo.webp",
    revoked: true,
  },
  {
    code: "DEMO-CARD-003",
    studentId: null,
    holderName: "[DEMO] Standalone Member",
    institution: "[DEMO] Partner Security Group",
    memberSince: "2026-01-10",
    validityEnd: "2028-01-10",
    photoUrl: "/logo.webp",
    revoked: false,
  },
];

let cardsCreated = 0;
let cardsExisting = 0;

for (const card of demoCards) {
  if (!card.studentId && !card.holderName) continue;
  const inserted = await sql`
    INSERT INTO public.membership_cards
      (student_id, holder_name, holder_institution, member_since,
       card_code, card_url, photo_url, validity_end, revoked_at, revoked_reason, issued_at)
    VALUES
      (${card.studentId}::uuid, ${card.holderName}, ${card.institution}, ${card.memberSince}::date,
       ${card.code}, NULL, ${card.photoUrl}, ${card.validityEnd}::date,
       ${card.revoked ? new Date().toISOString() : null}::timestamptz,
       ${card.revoked ? "[DEMO] Sample revoked card for design review" : null}, NOW())
    ON CONFLICT (card_code) DO NOTHING
    RETURNING id::text AS id
  `;
  if (inserted.length > 0) cardsCreated += 1;
  else cardsExisting += 1;
}

console.log(
  `db:seed-demo complete: students ${studentsCreated} created (${studentsExisting} existing), ` +
  `certificates ${certificatesCreated} created (${certificatesExisting} existing), ` +
  `membership cards ${cardsCreated} created (${cardsExisting} existing).`
);
