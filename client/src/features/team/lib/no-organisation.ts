import { requestErrorCode, requestErrorMessage, requestErrorStatus } from "@/lib/request-error";

const NO_ORGANISATION_CODE = "NO_ORGANISATION";
const NO_ORGANISATION_MESSAGE = /no organi[sz]ation context|organi[sz]ation context required/i;

/** A platform admin with no agency in context gets a 403 for this; any other failure is a normal error. */
export function isNoOrganisation(error: unknown): boolean {
  if (requestErrorStatus(error) !== 403) return false;
  return requestErrorCode(error) === NO_ORGANISATION_CODE || NO_ORGANISATION_MESSAGE.test(requestErrorMessage(error, ""));
}
