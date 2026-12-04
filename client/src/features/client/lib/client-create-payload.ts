import type { NeonClient } from "@/features/client/types/neon-client";

export interface ClientCreateValues {
  clientType: string;
  title: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  dob: string;
  houseNumber: string;
  street: string;
  city: string;
  country: string;
  postcode: string;
}

/** The POST body for the New Client form. Optional fields left blank are omitted. */
export function buildClientCreatePayload(form: ClientCreateValues): Partial<NeonClient> {
  return {
    firstName: form.firstName,
    surename: form.lastName,
    phoneNumber: form.phone.trim(),
    title: form.title || undefined,
    email: form.email || undefined,
    DOB: form.dob || undefined,
    badge: form.clientType || undefined,
    houseNumber: form.houseNumber || undefined,
    street: form.street || undefined,
    city: form.city || undefined,
    country: form.country || undefined,
    post_code: form.postcode || undefined,
  };
}
