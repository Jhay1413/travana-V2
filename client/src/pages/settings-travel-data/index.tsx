import { TravelDataPage } from "@/features/travel-data";

/** The Super Admin's editable view of the shared travel data (countries to hotels, board / room / package types). */
export default function SettingsTravelDataPage() {
  return <TravelDataPage canEdit />;
}
