import { TravelDataPage } from "@/features/travel-data";

/** Agency owners see the shared travel data read-only; the Super Admin edits it at /settings/travel-data. */
export default function AgencyTravelDataPage() {
  return <TravelDataPage canEdit={false} />;
}
