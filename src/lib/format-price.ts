const GBP_FORMATTER = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});

export function formatPrice(value: number | string | null | undefined): string {
  const numeric = Number(value);
  return GBP_FORMATTER.format(Number.isFinite(numeric) ? numeric : 0);
}

export function formatPublicPrice(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Price on enquiry";
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return "Price on enquiry";
  return formatPrice(numeric);
}
