import { z } from "zod";
import { ISELL_OPERATOR_ALIAS_LIMITS } from "@shared/isell-import/isell-operator-alias.contract";

// Every request of "New booking from HAY" is validated here before the controller. The HAY itself is normalised by the service
// (any case, "HAY 1234567" and so on); here it only has to be a short piece of text.

const uuid = z.string().uuid("Invalid id");
const idParams = z.object({ id: uuid });

export const createIsellImportValidator = z.object({
  body: z.object({ hays_ref: z.string().trim().min(1, "Enter the HAYS Ref").max(40, "That is not a HAYS Ref") }).strict(),
});

/** "Fill from iSell": the same typed HAY as a create; the service normalises it. */
export const previewIsellImportValidator = createIsellImportValidator;

/** Remember the operator staff picked for an iSell supplier name (the agency comes from the session, never the body). */
export const rememberIsellOperatorValidator = z.object({
  body: z.object({ supplierText: z.string().trim().min(1, "There is no iSell supplier name to remember").max(ISELL_OPERATOR_ALIAS_LIMITS.supplierTextMax), tourOperatorId: uuid }).strict(),
});

export const isellImportIdValidator = z.object({ params: idParams });

export const resolveIsellImportValidator = z.object({
  params: idParams,
  body: z
    .object({
      clientId: uuid.nullable().optional(),
      createClient: z.boolean().optional(),
      leadIndex: z.number().int().min(0).max(30).optional(),
      leadPhone: z.string().trim().min(1).max(20).optional(),
      leadFirstName: z.string().trim().min(1).max(80).optional(),
      leadLastName: z.string().trim().min(1).max(80).optional(),
      supplierRef: z.string().trim().min(1).max(60).optional(),
      holidayTypeId: uuid.optional(),
      lodgeId: uuid.optional(),
      tourOperatorId: uuid.optional(),
      accommodationId: uuid.optional(),
      boardBasisId: uuid.optional(),
      airportIds: z.record(z.string().regex(/^[A-Za-z]{3}$/, "Airport codes are three letters"), uuid).optional(),
      childAges: z.array(z.number().int().min(0).max(17)).max(12).optional(),
      confirmElements: z.boolean().optional(),
    })
    .strict()
    .refine((b) => !(b.clientId && b.createClient === true), { message: "Pick an existing client or create a new one, not both" }),
});
