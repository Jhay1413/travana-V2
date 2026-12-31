/** The wa.me chat link for a number in wa.me form (country code, digits only), else null. */
export function whatsappHref(digits: string | null): string | null {
  return digits && /^\d{6,15}$/.test(digits) ? `https://wa.me/${digits}` : null;
}
