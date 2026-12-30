const GBP_FORMATTER = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});

export function formatPrice(value: number | string | null | undefined): string {
  const numeric = Number(value);
  return GBP_FORMATTER.format(Number.isFinite(numeric) ? numeric : 0);
}
