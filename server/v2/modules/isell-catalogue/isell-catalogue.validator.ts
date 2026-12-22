import { z } from "zod";
import { PENDING_CATALOGUE_LIMITS } from "@shared/isell-import/isell-pending-catalogue.contract";

// The proposals a booking save may carry ("add this hotel / resort when the booking is saved"). Validated here, in the middleware
// of the booking create and update routes, before any controller. Country and destination ids are ids of EXISTING rows (the
// service checks them); a country or destination is never created.

const token = z.string().regex(/^[a-z][a-z0-9]{0,15}$/, "Invalid catalogue token");
const uuid = z.string().uuid("Invalid id");

const placeEntry = z
  .object({
    token,
    kind: z.enum(["resort", "hotel"]),
    name: z.string().trim().min(1, "A new hotel or resort needs a name").max(PENDING_CATALOGUE_LIMITS.nameMax, "That name is too long"),
    destinationId: uuid,
    countryId: uuid,
    resortId: uuid.nullable().optional(),
    resortToken: token.nullable().optional(),
  })
  .strict()
  .refine((e) => (e.kind === "hotel" ? !!e.resortId !== !!e.resortToken : !e.resortId && !e.resortToken), { message: "A hotel sits under exactly one resort, and a resort under none" });

const roomTypeEntry = z
  .object({ token, kind: z.literal("roomType"), name: z.string().trim().min(1, "A new room type needs a name").max(PENDING_CATALOGUE_LIMITS.nameMax, "That name is too long") })
  .strict();

export const pendingCatalogueEntrySchema = z.union([placeEntry, roomTypeEntry]);

export const pendingCatalogueSchema = z
  .array(pendingCatalogueEntrySchema)
  .max(PENDING_CATALOGUE_LIMITS.maxEntries, "Too many new hotels or resorts in one save")
  .refine((list) => new Set(list.map((e) => e.token)).size === list.length, { message: "Duplicate catalogue token" });
