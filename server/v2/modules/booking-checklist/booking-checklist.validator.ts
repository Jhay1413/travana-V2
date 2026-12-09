import { z } from "zod";

const uuid = (what: string) => z.string().uuid(`${what} must be a valid id`);

export const clientChecklistsValidator = z.object({
  params: z.object({ clientId: uuid("clientId") }),
});

export const setPassengersValidator = z.object({
  params: z.object({ bookingId: uuid("bookingId") }),
  body: z
    .object({
      // null = back to everyone saved on the client; "lead" stands for the client themself.
      passengerIds: z.array(z.union([z.literal("lead"), z.string().uuid("Each passenger id must be valid")])).min(1, "Choose at least one passenger").nullable(),
    })
    .strict(),
});

const PICK_UP_METHODS = z.enum(["in_shop", "emailed", "posted"]);

export const stepActionValidator = z.object({
  params: z.object({ bookingId: uuid("bookingId") }),
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("markCheckedIn") }).strict(),
    z.object({ action: z.literal("undoCheckIn") }).strict(),
    z.object({ action: z.literal("setPickUp"), method: PICK_UP_METHODS }).strict(),
    z.object({ action: z.literal("undoPickUp") }).strict(),
    z.object({ action: z.literal("complete") }).strict(),
    z.object({ action: z.literal("reopen") }).strict(),
    z.object({ action: z.literal("undoManual"), step: z.enum(["passportInfo", "ticketsInHouse"]) }).strict(),
  ]),
});

export type SetPassengersParsed = z.infer<typeof setPassengersValidator>["body"];
export type StepActionParsed = z.infer<typeof stepActionValidator>["body"];
