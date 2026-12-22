import { useState, useEffect, useRef } from "react";
import { useFieldArray, useFormContext, useWatch, type Control } from "react-hook-form";
import type { ExtrasFormValues } from "@/features/booking/types";
import { useCruiseStayAccommodations } from "@/features/quote/components/hooks/use-cruise-stay-accommodations";
import {
  ArrowLeftRight,
  Car,
  Ticket,
  Coffee,
  ParkingSquare,
  Hotel,
  Plane,
  X,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { AddBoardBasisModal } from "@/features/lookups/components/lookups/add-board-basis-modal";
import { AddRoomTypeModal } from "@/features/lookups/components/lookups/add-room-type-modal";
import { AddAccommodationModal } from "@/features/lookups/components/lookups/add-accommodation-modal";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { fmControlClass, fmInputClass, fmLabelClass, fmSmallButtonClass } from "@/features/quote/components/fm-classes";
import {
  useAirports,
  useTourOperators,
  useBoardBasisWithSelected,
  useAccommodationSearch,
  useRoomTypesWithSelected,
} from "@/hooks/queries";
import { autoExtraCommission, extraCommissionPct, nextExtraCommission } from "@/features/quote/lib/extra-commission";
import { operatorCommissionPct } from "@/features/quote/lib/pricing";
import { includedPackageResets } from "@/features/quote/lib/extras-included-toggle";
import { withExtraDateDefaults, type ExtrasDateContext } from "@/features/quote/lib/extras-date-defaults";
import { orderBoardBasisRows, pendingOptionsFor, usePendingCatalogue, withSavedOption } from "@/features/lookups";
import { QuoteFlightLegs } from "@/features/quote/components/drawer-sections/QuoteDrawerFlightsSection";
import { EMPTY_FLIGHT_FIELDS } from "@/features/quote/lib/holiday-kind-rules";
import { operatorSelectOptions, useOperatorNames } from "@/features/tour-operator";

// ─── Types ────────────────────────────────────────────────────────────────────

type ExtraType = "transfer" | "carHire" | "attractionTicket" | "loungePass" | "airportParking" | "extraAccommodation";

const EXTRA_OPTIONS: { type: ExtraType; label: string; icon: LucideIcon; color: string }[] = [
  { type: "transfer", label: "Transfer", icon: ArrowLeftRight, color: "text-sky-600" },
  { type: "carHire", label: "Car Hire", icon: Car, color: "text-amber-600" },
  { type: "attractionTicket", label: "Attraction Ticket", icon: Ticket, color: "text-purple-600" },
  { type: "loungePass", label: "Lounge Pass", icon: Coffee, color: "text-rose-600" },
  { type: "airportParking", label: "Airport Parking", icon: ParkingSquare, color: "text-emerald-600" },
  { type: "extraAccommodation", label: "Extra Accommodation", icon: Hotel, color: "text-blue-600" },
];

// ─── Extra Card Wrapper ───────────────────────────────────────────────────────

function ExtraCard({ icon: Icon, title, iconColor, onRemove, removeTestId, children }: {
  icon: LucideIcon;
  title: string;
  iconColor: string;
  onRemove: () => void;
  removeTestId?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-black/8 dark:border-white/8 bg-black/[0.02] dark:bg-white/[0.02] p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className={`flex items-center gap-2 text-xs font-semibold ${iconColor}`}>
          <Icon className="h-3.5 w-3.5" />
          {title}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onRemove} className="h-6 w-6 p-0 text-black/40 hover:text-red-500" data-testid={removeTestId}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
      {children}
    </div>
  );
}

// ─── Shared Field Row Helpers ─────────────────────────────────────────────────

function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="fm-grid fm-g3">{children}</div>;
}

function IncludedToggle({ control, name, onInclude }: { control: Control<ExtrasFormValues>; name: any; onInclude?: () => void }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="flex items-center gap-2 pt-1">
          <FormControl>
            <Switch
              checked={field.value}
              onCheckedChange={(checked) => {
                field.onChange(checked);
                if (checked) onInclude?.();
              }}
            />
          </FormControl>
          <FormLabel className={`${fmLabelClass} cursor-pointer`}>Included in package</FormLabel>
        </FormItem>
      )}
    />
  );
}

function CostCommissionFields({ control, costName, commissionName }: { control: Control<ExtrasFormValues>; costName: any; commissionName: any }) {
  const { setValue: setFormValue } = useFormContext();
  const manualName = String(costName).replace(/.cost$/, ".commissionManual");
  // The cost only reaches the customer total while the extra is NOT included in the package.
  const includedName = String(costName).replace(/\.cost$/,".isIncludedInPackage");
  const included = useWatch({ control, name: includedName as any }) as boolean | undefined;
  const costValue = useWatch({ control, name: costName }) as number | string | undefined;
  const showIncludedHint = included !== false && (Number(costValue) || 0) > 0;
  return (
    <>
      <FormField control={control} name={costName} render={({ field }) => (
        <FormItem>
          <FormLabel className={fmLabelClass}>Cost (£)</FormLabel>
          <FormControl><Input type="number" min={0} step={0.01} className={fmInputClass} {...field} /></FormControl>
          {showIncludedHint && (
            <p className="text-[10px] text-amber-700" data-testid="extra-cost-included-hint">Not added to the total while included in the package.</p>
          )}
          <FormMessage />
        </FormItem>
      )} />
      <FormField control={control} name={commissionName} render={({ field }) => (
        <FormItem>
          <FormLabel className={fmLabelClass}>Commission (£)</FormLabel>
          <FormControl>
            <Input
              type="number"
              min={0}
              step={0.01}
              className={fmInputClass}
              data-testid="extra-commission-input"
              {...field}
              onChange={(e) => {
                field.onChange(e);
                // Typed by hand: stop auto-calculating this extra.
                setFormValue(manualName, true);
              }}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )} />
    </>
  );
}

function BookingRefTourOpFields({ control, prefix }: { control: Control<ExtrasFormValues>; prefix: string }) {
  const { data: tourOperatorsData } = useTourOperators();
  const operatorNames = useOperatorNames();
  return (
    <>
      <FormField control={control} name={`${prefix}.bookingRef` as any} render={({ field }) => (
        <FormItem>
          <FormLabel className={fmLabelClass}>Booking ref</FormLabel>
          <FormControl><Input className={fmInputClass} placeholder="Optional" {...field} /></FormControl>
        </FormItem>
      )} />
      <FormField control={control} name={`${prefix}.tourOperatorId` as any} render={({ field }) => (
        <FormItem>
          <FormLabel className={fmLabelClass}>Tour operator</FormLabel>
          <FormControl>
            <SearchableSelect
              className={fmControlClass}
              options={operatorSelectOptions(tourOperatorsData, field.value, operatorNames[field.value ?? ""])}
              value={field.value ?? ""}
              onValueChange={field.onChange}
              placeholder="Select operator"
            />
          </FormControl>
        </FormItem>
      )} />
    </>
  );
}

/**
 * Keeps an extra's commission = cost × its operator's % (main operator's % when it has none) while it is
 * NOT included in the package, until the agent types a commission by hand. Also shows the figure on the card.
 * Only a change to cost / included / operator recalculates, so opening a saved extra never rewrites it.
 */
function ExtraCommissionSummary({ control, prefix, mainTourOperatorId }: { control: Control<ExtrasFormValues>; prefix: string; mainTourOperatorId: string }) {
  const { setValue } = useFormContext();
  const { data: tourOperatorsData } = useTourOperators();
  const cost = useWatch({ control, name: `${prefix}.cost` as any }) as number | string | undefined;
  const included = useWatch({ control, name: `${prefix}.isIncludedInPackage` as any }) as boolean | undefined;
  const operatorId = useWatch({ control, name: `${prefix}.tourOperatorId` as any }) as string | undefined;
  const manual = useWatch({ control, name: `${prefix}.commissionManual` as any }) as boolean | undefined;
  const commission = useWatch({ control, name: `${prefix}.commission` as any }) as number | string | undefined;

  const pctFor = (id: string | undefined) =>
    operatorCommissionPct(id ? (tourOperatorsData || []).find((o: { id: string }) => o.id === id) : undefined);
  const extraOperatorPct = pctFor(operatorId);
  const mainOperatorPct = pctFor(mainTourOperatorId);
  const input = { cost, isIncludedInPackage: included, extraOperatorPct, mainOperatorPct };

  const key = `${Number(cost) || 0}|${included}|${operatorId ?? ""}`;
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    const next = nextExtraCommission({ ...input, manual });
    if (next != null) setValue(`${prefix}.commission`, next, { shouldDirty: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const pct = extraCommissionPct(extraOperatorPct, mainOperatorPct);
  const shown = Number(commission) || 0;
  let note = "";
  if (included !== false) note = "Included in package - covered by the package commission";
  else if (manual) note = "set by hand";
  else if (pct == null) note = "no operator commission rate set";
  else note = `${pct}% of £${(Number(cost) || 0).toFixed(2)} = £${autoExtraCommission(input).toFixed(2)}`;
  return (
    <p className="text-[11px] text-black/55" data-testid="extra-commission-summary">
      <span className="font-semibold text-black/75">Commission £{shown.toFixed(2)}</span> ({note})
    </p>
  );
}

// ─── Transfer Extra ───────────────────────────────────────────────────────────

function TransferExtra({ control, index, mainTourOperatorId, setValue, onRemove }: {
  control: Control<ExtrasFormValues>;
  index: number;
  mainTourOperatorId: string;
  setValue: (name: any, value: any) => void;
  onRemove: () => void;
}) {
  const p = `transfers.${index}`;
  return (
    <ExtraCard icon={ArrowLeftRight} title={`Transfer ${index + 1}`} iconColor="text-sky-600" onRemove={onRemove}>
      <FieldGrid>
        <FormField control={control} name={`${p}.pickUpLocation` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Pick-up location</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Manchester Airport" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dropOffLocation` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Drop-off location</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Hotel Melia" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.pickUpDate` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Pick-up date</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.pickUpTime` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Pick-up time</FormLabel>
            <FormControl><Input type="time" className={fmInputClass} {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dropOffDate` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Drop-off date</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dropOffTime` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Drop-off time</FormLabel>
            <FormControl><Input type="time" className={fmInputClass} {...field} /></FormControl>
          </FormItem>
        )} />
        <BookingRefTourOpFields control={control} prefix={p} />
        <CostCommissionFields control={control} costName={`${p}.cost`} commissionName={`${p}.commission`} />
        <FormField control={control} name={`${p}.note` as any} render={({ field }) => (
          <FormItem className="sm:col-span-2 md:col-span-3">
            <FormLabel className={fmLabelClass}>Note</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="Optional note" {...field} /></FormControl>
          </FormItem>
        )} />
      </FieldGrid>
      <ExtraCommissionSummary control={control} prefix={p} mainTourOperatorId={mainTourOperatorId} />
      <IncludedToggle control={control} name={`${p}.isIncludedInPackage`} onInclude={() => includedPackageResets(p, mainTourOperatorId).forEach((r) => setValue(r.path, r.value))} />
    </ExtraCard>
  );
}

// ─── Car Hire Extra ───────────────────────────────────────────────────────────

function CarHireExtra({ control, index, mainTourOperatorId, setValue, onRemove }: {
  control: Control<ExtrasFormValues>;
  index: number;
  mainTourOperatorId: string;
  setValue: (name: any, value: any) => void;
  onRemove: () => void;
}) {
  const p = `carHires.${index}`;
  return (
    <ExtraCard icon={Car} title={`Car Hire ${index + 1}`} iconColor="text-amber-600" onRemove={onRemove}>
      <FieldGrid>
        <FormField control={control} name={`${p}.pickUpLocation` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Pick-up location</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Airport terminal" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dropOffLocation` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Drop-off location</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Same location" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.pickUpDate` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Pick-up date</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.pickUpTime` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Pick-up time</FormLabel>
            <FormControl><Input type="time" className={fmInputClass} {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dropOffDate` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Drop-off date</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dropOffTime` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Drop-off time</FormLabel>
            <FormControl><Input type="time" className={fmInputClass} {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.noOfDays` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>No. of days</FormLabel>
            <FormControl><Input type="number" min={1} className={fmInputClass} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.driverAge` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Driver age</FormLabel>
            <FormControl><Input type="number" min={17} className={fmInputClass} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <BookingRefTourOpFields control={control} prefix={p} />
        <CostCommissionFields control={control} costName={`${p}.cost`} commissionName={`${p}.commission`} />
      </FieldGrid>
      <ExtraCommissionSummary control={control} prefix={p} mainTourOperatorId={mainTourOperatorId} />
      <IncludedToggle control={control} name={`${p}.isIncludedInPackage`} onInclude={() => includedPackageResets(p, mainTourOperatorId).forEach((r) => setValue(r.path, r.value))} />
    </ExtraCard>
  );
}

// ─── Attraction Ticket Extra ──────────────────────────────────────────────────

function AttractionTicketExtra({ control, index, mainTourOperatorId, setValue, onRemove }: {
  control: Control<ExtrasFormValues>;
  index: number;
  mainTourOperatorId: string;
  setValue: (name: any, value: any) => void;
  onRemove: () => void;
}) {
  const p = `attractionTickets.${index}`;
  return (
    <ExtraCard icon={Ticket} title={`Attraction Ticket ${index + 1}`} iconColor="text-purple-600" onRemove={onRemove}>
      <FieldGrid>
        <FormField control={control} name={`${p}.ticketType` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Ticket type</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Theme park, Museum" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dateOfVisit` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Date of visit</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.numberOfTickets` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>No. of tickets</FormLabel>
            <FormControl><Input type="number" min={1} className={fmInputClass} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <BookingRefTourOpFields control={control} prefix={p} />
        <CostCommissionFields control={control} costName={`${p}.cost`} commissionName={`${p}.commission`} />
      </FieldGrid>
      <ExtraCommissionSummary control={control} prefix={p} mainTourOperatorId={mainTourOperatorId} />
      <IncludedToggle control={control} name={`${p}.isIncludedInPackage`} onInclude={() => includedPackageResets(p, mainTourOperatorId).forEach((r) => setValue(r.path, r.value))} />
    </ExtraCard>
  );
}

// ─── Lounge Pass Extra ────────────────────────────────────────────────────────

function LoungePassExtra({ control, index, airportOptions, mainTourOperatorId, setValue, onRemove }: {
  control: Control<ExtrasFormValues>;
  index: number;
  airportOptions: { value: string; label: string }[];
  mainTourOperatorId: string;
  setValue: (name: any, value: any) => void;
  onRemove: () => void;
}) {
  const p = `loungePasses.${index}`;
  return (
    <ExtraCard icon={Coffee} title={`Lounge Pass ${index + 1}`} iconColor="text-rose-600" onRemove={onRemove}>
      <FieldGrid>
        <FormField control={control} name={`${p}.airportId` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Airport</FormLabel>
            <FormControl>
              <SearchableSelect className={fmControlClass} options={airportOptions} value={field.value ?? ""} onValueChange={field.onChange} placeholder="Select airport" />
            </FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.terminal` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Terminal</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. T1, T2" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.dateOfUsage` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Date of usage</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <BookingRefTourOpFields control={control} prefix={p} />
        <CostCommissionFields control={control} costName={`${p}.cost`} commissionName={`${p}.commission`} />
        <FormField control={control} name={`${p}.note` as any} render={({ field }) => (
          <FormItem className="sm:col-span-2 md:col-span-3">
            <FormLabel className={fmLabelClass}>Note</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="Optional note" {...field} /></FormControl>
          </FormItem>
        )} />
      </FieldGrid>
      <ExtraCommissionSummary control={control} prefix={p} mainTourOperatorId={mainTourOperatorId} />
      <IncludedToggle control={control} name={`${p}.isIncludedInPackage`} onInclude={() => includedPackageResets(p, mainTourOperatorId).forEach((r) => setValue(r.path, r.value))} />
    </ExtraCard>
  );
}

// ─── Airport Parking Extra ────────────────────────────────────────────────────

function AirportParkingExtra({ control, index, airportOptions, mainTourOperatorId, setValue, onRemove }: {
  control: Control<ExtrasFormValues>;
  index: number;
  airportOptions: { value: string; label: string }[];
  mainTourOperatorId: string;
  setValue: (name: any, value: any) => void;
  onRemove: () => void;
}) {
  const p = `airportParkings.${index}`;
  return (
    <ExtraCard icon={ParkingSquare} title={`Airport Parking ${index + 1}`} iconColor="text-emerald-600" onRemove={onRemove}>
      <FieldGrid>
        <FormField control={control} name={`${p}.airportId` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Airport</FormLabel>
            <FormControl>
              <SearchableSelect className={fmControlClass} options={airportOptions} value={field.value ?? ""} onValueChange={field.onChange} placeholder="Select airport" />
            </FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.parkingType` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Parking type</FormLabel>
            <FormControl>
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger className={fmInputClass}><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="short-stay">Short Stay</SelectItem>
                  <SelectItem value="long-stay">Long Stay</SelectItem>
                  <SelectItem value="meet-and-greet">Meet & Greet</SelectItem>
                  <SelectItem value="valet">Valet</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.parkingDate` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Parking date</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.duration` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Duration</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. 14 days" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.carMake` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Car make</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Ford" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.carModel` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Car model</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Focus" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.colour` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Colour</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. Silver" {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.carRegNumber` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Reg number</FormLabel>
            <FormControl><Input className={fmInputClass} placeholder="e.g. AB12 CDE" {...field} /></FormControl>
          </FormItem>
        )} />
        <BookingRefTourOpFields control={control} prefix={p} />
        <CostCommissionFields control={control} costName={`${p}.cost`} commissionName={`${p}.commission`} />
      </FieldGrid>
      <ExtraCommissionSummary control={control} prefix={p} mainTourOperatorId={mainTourOperatorId} />
      <IncludedToggle control={control} name={`${p}.isIncludedInPackage`} onInclude={() => includedPackageResets(p, mainTourOperatorId).forEach((r) => setValue(r.path, r.value))} />
    </ExtraCard>
  );
}

// ─── Extra Accommodation ──────────────────────────────────────────────────────

function ExtraAccommodationExtra({ control, index, initialLabel, boardBasisOptions, roomTypeOptions, mainTourOperatorId, setValue, onRemove, quoteCountryId, quoteDestinationId, quoteResortId }: {
  control: Control<ExtrasFormValues>;
  index: number;
  initialLabel?: string;
  boardBasisOptions: { value: string; label: string }[];
  roomTypeOptions: { value: string; label: string }[];
  mainTourOperatorId: string;
  setValue: (name: any, value: any) => void;
  onRemove: () => void;
  // Pre-fill the Add-Accommodation modal from the quote's own destination.
  quoteCountryId?: string;
  quoteDestinationId?: string;
  quoteResortId?: string;
}) {
  const p = `extraAccommodations.${index}`;
  const [accomSearch, setAccomSearch] = useState("");
  const [accomLabel, setAccomLabel] = useState(initialLabel ?? "");
  useEffect(() => { if (initialLabel && !accomLabel) setAccomLabel(initialLabel); }, [initialLabel]);
  const { data: accommodationsData, isFetching: isAccomFetching } = useAccommodationSearch(accomSearch);
  const pendingEntries = usePendingCatalogue();
  const accommodationOptions = (accommodationsData || []).map((a: any) => ({ value: a.id, label: a.name || a.id }));
  const [showAddBoardBasis, setShowAddBoardBasis] = useState(false);
  const [showAddRoomType, setShowAddRoomType] = useState(false);
  const [showAddAccomModal, setShowAddAccomModal] = useState(false);
  const [boardBasisSearch, setBoardBasisSearch] = useState("");
  const [roomTypeSearch, setRoomTypeSearch] = useState("");

  return (
    <ExtraCard icon={Hotel} title={`Extra Accommodation ${index + 1}`} iconColor="text-blue-600" onRemove={onRemove}>
      <p className="text-[10px] text-black/40 dark:text-white/40 -mt-1">Will be added with <span className="font-semibold">is_primary = false</span></p>
      <AddBoardBasisModal
        open={showAddBoardBasis}
        onOpenChange={setShowAddBoardBasis}
        initialName={boardBasisSearch}
        onSuccess={(bb) => { setValue(`${p}.boardBasisId`, bb.id); setBoardBasisSearch(""); }}
      />
      <AddRoomTypeModal
        open={showAddRoomType}
        onOpenChange={setShowAddRoomType}
        initialName={roomTypeSearch}
        onSuccess={(rt) => { setValue(`${p}.roomType`, rt.id); setRoomTypeSearch(""); }}
      />
      <AddAccommodationModal
        open={showAddAccomModal}
        onOpenChange={setShowAddAccomModal}
        initialName={accomSearch}
        initialCountryId={quoteCountryId}
        initialDestinationId={quoteDestinationId}
        initialResortId={quoteResortId}
        onSuccess={(acc) => {
          setValue(`${p}.accommodationId`, acc.id);
          setAccomLabel(acc.name);
          setAccomSearch("");
        }}
      />
      <FieldGrid>
        <FormField control={control} name={`${p}.accommodationId` as any} render={({ field }) => (
          <FormItem className="sm:col-span-2">
            <FormLabel className={fmLabelClass}>Accommodation</FormLabel>
            <FormControl>
              <SearchableSelect
                className={fmControlClass}
                options={[...accommodationOptions, ...pendingOptionsFor(pendingEntries, "hotel", field.value)]}
                value={field.value ?? ""}
                onValueChange={(val) => {
                  field.onChange(val);
                  const selected = accommodationsData?.find((a: any) => a.id === val);
                  if (selected) setAccomLabel(selected.name || selected.id);
                }}
                onSearch={setAccomSearch}
                isLoading={isAccomFetching}
                selectedLabel={accomLabel}
                emptyMessage={!accomSearch ? "Type to search accommodations..." : "No accommodations found."}
                onAddNew={
                  accomSearch && !isAccomFetching && (!accommodationsData || accommodationsData.length === 0)
                    ? () => setShowAddAccomModal(true)
                    : undefined
                }
                addNewLabel="Add Accommodation"
                placeholder="Search accommodation"
              />
            </FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.boardBasisId` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Board basis</FormLabel>
            <FormControl>
              <SearchableSelect
                className={fmControlClass}
                options={boardBasisOptions}
                value={field.value ?? ""}
                onValueChange={field.onChange}
                onSearchCapture={setBoardBasisSearch}
                onAddNew={() => setShowAddBoardBasis(true)}
                addNewLabel="Add Board Basis"
                placeholder="Select board basis..."
              />
            </FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.roomType` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Room type</FormLabel>
            <FormControl>
              <SearchableSelect
                className={fmControlClass}
                options={withSavedOption([...roomTypeOptions, ...pendingOptionsFor(pendingEntries, "roomType", field.value)], field.value)}
                value={field.value ?? ""}
                onValueChange={field.onChange}
                onSearchCapture={setRoomTypeSearch}
                onAddNew={() => setShowAddRoomType(true)}
                addNewLabel="Add Room Type"
                placeholder="Select room type..."
                selectedFirst
              />
            </FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.checkInDate` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Check-in date</FormLabel>
            <FormControl><DatePicker variant="fm" value={field.value ?? ""} onChange={field.onChange} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.checkInTime` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>Check-in time</FormLabel>
            <FormControl><Input type="time" className={fmInputClass} {...field} /></FormControl>
          </FormItem>
        )} />
        <FormField control={control} name={`${p}.noOfNights` as any} render={({ field }) => (
          <FormItem>
            <FormLabel className={fmLabelClass}>No. of nights</FormLabel>
            <FormControl><Input type="number" min={0} className={fmInputClass} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <BookingRefTourOpFields control={control} prefix={p} />
        <CostCommissionFields control={control} costName={`${p}.cost`} commissionName={`${p}.commission`} />
      </FieldGrid>
      <ExtraCommissionSummary control={control} prefix={p} mainTourOperatorId={mainTourOperatorId} />
      <IncludedToggle control={control} name={`${p}.isIncludedInPackage`} onInclude={() => includedPackageResets(p, mainTourOperatorId).forEach((r) => setValue(r.path, r.value))} />
    </ExtraCard>
  );
}

// ─── Main Extras Section ──────────────────────────────────────────────────────

export function QuoteExtrasSection({ control, initialAccomLabels = [], mainTourOperatorId = "", isCruise = false, allowFlightExtra = false }: { control: Control<ExtrasFormValues>; initialAccomLabels?: string[]; mainTourOperatorId?: string; isCruise?: boolean; /** Offer the Flight add-on (Hotel Only). */ allowFlightExtra?: boolean }) {
  const formMethods = useFormContext();
  const { setValue } = formMethods;
  const flightExtraOn = allowFlightExtra && formMethods.watch("flightExtra") === true;
  // Removing the Flight extra empties the flight fields it is bound to.
  const removeFlightExtra = () => {
    for (const [key, value] of Object.entries(EMPTY_FLIGHT_FIELDS)) {
      setValue(key, Array.isArray(value) ? [] : value, { shouldDirty: true });
    }
    setValue("flightExtra", false, { shouldDirty: true });
  };
  // The quote's selected destination lives on the same form — use it to
  // pre-fill the Add-Accommodation modal so agents don't re-enter it.
  const quoteCountryId = formMethods.watch("country") as string | undefined;
  const quoteDestinationId = formMethods.watch("destination") as string | undefined;
  const quoteResortId = formMethods.watch("resort") as string | undefined;
  const { data: airportsData } = useAirports();
  // Hidden board / room types already on this quote's extra stays still show.
  const savedExtraStays = (formMethods.watch("extraAccommodations") ?? []) as Array<{ boardBasisId?: string; roomType?: string }>;
  const { data: boardBasisData } = useBoardBasisWithSelected(savedExtraStays.map((s) => s.boardBasisId));
  const { data: roomTypesData } = useRoomTypesWithSelected(savedExtraStays.map((s) => s.roomType));

  // Include the IATA code in the label so the client-side search matches codes
  // like "NCL" (Newcastle) as well as the airport name.
  const airportOptions = (airportsData || []).map((a: any) => ({
    value: a.id,
    label: a.airport_code ? `${a.airport_name || a.id} (${a.airport_code})` : a.airport_name || a.id,
  }));
  const boardBasisOptions = orderBoardBasisRows(boardBasisData || []).map((b: any) => ({ value: b.id, label: b.type || b.id }));
  const roomTypeOptions = (roomTypesData || []).map((r: any) => ({ value: r.id, label: r.name || r.type || r.id }));

  const { fields: transfers, append: addTransfer, remove: removeTransfer } = useFieldArray({ control, name: "transfers" });
  const { fields: carHires, append: addCarHire, remove: removeCarHire } = useFieldArray({ control, name: "carHires" });
  const { fields: attractionTickets, append: addAttractionTicket, remove: removeAttractionTicket } = useFieldArray({ control, name: "attractionTickets" });
  const { fields: loungePasses, append: addLoungePass, remove: removeLoungePass } = useFieldArray({ control, name: "loungePasses" });
  const { fields: airportParkings, append: addAirportParking, remove: removeAirportParking } = useFieldArray({ control, name: "airportParkings" });
  const { fields: extraAccommodations, append: addExtraAccommodation, remove: removeExtraAccommodation, replace: replaceExtraAccommodations } = useFieldArray({ control, name: "extraAccommodations" });

  // Auto-manage pre/post-cruise hotel rows from the stay counts, and keep
  // extra-accommodation check-in dates aligned with the cruise date. Uses this
  // section's own field array so the managed rows render immediately.
  useCruiseStayAccommodations({ isCruise, replace: replaceExtraAccommodations as unknown as (items: any[]) => void });

  const totalExtras = transfers.length + carHires.length + attractionTickets.length + loungePasses.length + airportParkings.length + extraAccommodations.length + (flightExtraOn ? 1 : 0);

  const handleAdd = (type: ExtraType) => {
    // New rows pick up the quote travel / return dates (empty fields only).
    const v = formMethods.getValues();
    const dates: ExtrasDateContext = {
      travelDate: v.travelDate, checkInDate: v.checkInDate, cruiseDate: v.cruiseDate,
      inboundDepartDate: v.inboundDepartDate, nights: v.nights,
    };
    if (type === "transfer") addTransfer(withExtraDateDefaults(type, { bookingRef: "", tourOperatorId: "", pickUpLocation: "", dropOffLocation: "", pickUpDate: "", pickUpTime: "", dropOffDate: "", dropOffTime: "", note: "", cost: 0, commission: 0, isIncludedInPackage: true }, dates));
    else if (type === "carHire") addCarHire(withExtraDateDefaults(type, { bookingRef: "", tourOperatorId: "", pickUpLocation: "", dropOffLocation: "", pickUpDate: "", pickUpTime: "", dropOffDate: "", dropOffTime: "", noOfDays: 1, driverAge: 25, cost: 0, commission: 0, isIncludedInPackage: true }, dates));
    else if (type === "attractionTicket") addAttractionTicket(withExtraDateDefaults(type, { bookingRef: "", tourOperatorId: "", ticketType: "", dateOfVisit: "", numberOfTickets: 1, cost: 0, commission: 0, isIncludedInPackage: true }, dates));
    else if (type === "loungePass") addLoungePass(withExtraDateDefaults(type, { bookingRef: "", tourOperatorId: "", airportId: "", terminal: "", dateOfUsage: "", note: "", cost: 0, commission: 0, isIncludedInPackage: true }, dates));
    else if (type === "airportParking") addAirportParking(withExtraDateDefaults(type, { bookingRef: "", tourOperatorId: "", airportId: "", parkingType: "", parkingDate: "", carMake: "", carModel: "", colour: "", carRegNumber: "", duration: "", cost: 0, commission: 0, isIncludedInPackage: true }, dates));
    else if (type === "extraAccommodation") addExtraAccommodation(withExtraDateDefaults(type, { bookingRef: "", tourOperatorId: "", accommodationId: "", boardBasisId: "", roomType: "", checkInDate: "", checkInTime: "", noOfNights: 0, cost: 0, commission: 0, isIncludedInPackage: true }, dates));
  };

  return (
    <div>
      <div className="mb-4 flex items-center justify-end">
        {totalExtras > 0 && (
          <span className="rounded-full bg-[#D1FAE5] px-3 py-1 text-xs font-semibold text-[#047857]">
            {totalExtras} added
          </span>
        )}
      </div>

      {/* Add Extra Buttons */}
      <div className="flex flex-wrap gap-2 mb-4">
        {EXTRA_OPTIONS.map(({ type, label, icon: Icon, color }) => (
          <Button
            key={type}
            type="button"
            variant="outline"
            size="sm"
            className={`${fmSmallButtonClass} gap-1.5`}
            onClick={() => handleAdd(type)}
          >
            <Icon className={`h-3 w-3 ${color}`} />
            <Plus className="h-2.5 w-2.5 text-black/40" />
            {label}
          </Button>
        ))}
        {allowFlightExtra && !flightExtraOn && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={`${fmSmallButtonClass} gap-1.5`}
            onClick={() => setValue("flightExtra", true, { shouldDirty: true })}
            data-testid="button-add-extra-flight"
          >
            <Plane className="h-3 w-3 text-sky-600" />
            <Plus className="h-2.5 w-2.5 text-black/40" />
            Flight
          </Button>
        )}
      </div>

      {/* No extras placeholder */}
      {totalExtras === 0 && (
        <p className="text-xs text-black/40 dark:text-white/40 text-center py-2">
          Click the buttons above to add extras to this quote
        </p>
      )}

      {/* Rendered extras */}
      {totalExtras > 0 && (
        <div className="space-y-3">
          {flightExtraOn && (
            <div data-testid="extra-flight">
              <ExtraCard icon={Plane} title="Flight" iconColor="text-sky-600" onRemove={removeFlightExtra} removeTestId="button-remove-extra-flight">
                <QuoteFlightLegs />
              </ExtraCard>
            </div>
          )}
          {transfers.map((field, idx) => (
            <TransferExtra key={field.id} control={control} index={idx} mainTourOperatorId={mainTourOperatorId} setValue={setValue} onRemove={() => removeTransfer(idx)} />
          ))}
          {carHires.map((field, idx) => (
            <CarHireExtra key={field.id} control={control} index={idx} mainTourOperatorId={mainTourOperatorId} setValue={setValue} onRemove={() => removeCarHire(idx)} />
          ))}
          {attractionTickets.map((field, idx) => (
            <AttractionTicketExtra key={field.id} control={control} index={idx} mainTourOperatorId={mainTourOperatorId} setValue={setValue} onRemove={() => removeAttractionTicket(idx)} />
          ))}
          {loungePasses.map((field, idx) => (
            <LoungePassExtra key={field.id} control={control} index={idx} airportOptions={airportOptions} mainTourOperatorId={mainTourOperatorId} setValue={setValue} onRemove={() => removeLoungePass(idx)} />
          ))}
          {airportParkings.map((field, idx) => (
            <AirportParkingExtra key={field.id} control={control} index={idx} airportOptions={airportOptions} mainTourOperatorId={mainTourOperatorId} setValue={setValue} onRemove={() => removeAirportParking(idx)} />
          ))}
          {extraAccommodations.map((field, idx) => (
            <ExtraAccommodationExtra key={field.id} control={control} index={idx} initialLabel={initialAccomLabels[idx]} boardBasisOptions={boardBasisOptions} roomTypeOptions={roomTypeOptions} mainTourOperatorId={mainTourOperatorId} setValue={setValue} quoteCountryId={quoteCountryId} quoteDestinationId={quoteDestinationId} quoteResortId={quoteResortId} onRemove={() => removeExtraAccommodation(idx)} />
          ))}
        </div>
      )}
    </div>
  );
}
