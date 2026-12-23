export const REQUIRED_ENV = [
  "DATABASE_URL",
  "SESSION_SECRET",
  "ADMIN_SECRET",
  "RESEND_API_KEY",
] as const;

export function checkRequiredEnv(): string[] {
  return REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
}
