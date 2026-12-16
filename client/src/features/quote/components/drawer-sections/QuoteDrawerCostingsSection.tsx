import { useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { PoundSterling, Lock } from "lucide-react";
import { formSectionDomId } from "@/features/quote/lib/quote-section-ids";
import { Input } from "@/components/ui/input";
import { FormSection } from "@/components/shared/form-shell";
import { fmInputClass, fmLabelClass } from "@/features/quote/components/fm-classes";
import { useQuoteFormSources } from "@/features/quote/lib/form-sources";
import { operatorCommissionPct, recomputePricing, totalPerTraveller, type PricingField } from "@/features/quote/lib/pricing";
import { extrasCustomerTotal, formTotalProfit } from "@/features/quote/lib/quote-money";
import { cn } from "@/lib/utils";
import type { SharedHolidayFormValues } from "@/features/quote/types";

const PRICE_FIELDS: { name: PricingField; label: string }[] = [
  { name: "price", label: "Total price" },
  { name: "discount", label: "Discount" },
  { name: "serviceCharge", label: "Service charge" },
];

const round2 = (n: number) => parseFloat(n.toFixed(2));

const PREFIX: Partial<Record<PricingField, string>> = { discount: "−", serviceCharge: "+" };

function PoundInput({ className, prefix = "£", ...props }: React.ComponentProps<typeof Input> & { prefix?: string }) {
  return (
    <div className="relative">
      <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#6B7686]">{prefix}</span>
      <Input type="number" step="0.01" min={0} className={cn(fmInputClass, "pl-7", className)} {...props} />
    </div>
  );
}

/**
 * "Costings" drawer section: Total Price · Commission · Discount · Serv Charge
 * · Total Profit.
 *
 * The stored `commission` field is already net (operator commission − discount
 * + service charge), and that net figure is what the rest of the app calls
 * profit. So the drawer shows the stored value as "Total Profit" and exposes
 * the gross operator commission (stored + discount − service charge) as the
 * editable "Commission" — the same split the card layout's breakdown line
 * prints.
 */
export function QuoteDrawerCostingsSection({ priceOnly = false }: { /** The deal finder form asks for the total price only; commission, discount, service charge and profit are agency business. */ priceOnly?: boolean } = {}) {
  const { control, getValues, setValue } = useFormContext<SharedHolidayFormValues>();
  const { useTourOperators } = useQuoteFormSources();
  const { data: tourOperatorsData } = useTourOperators();
  const [price, commission, discount, serviceCharge, pricePerPerson] = useWatch({
    control,
    name: ["price", "commission", "discount", "serviceCharge", "pricePerPerson"],
  });

  const [dealAdults, dealChildren] = useWatch({ control, name: ["passengersAdults", "passengersChildren"] });
  const [transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations] = useWatch({
    control,
    name: ["transfers", "carHires", "attractionTickets", "loungePasses", "airportParkings", "extraAccommodations"],
  });
  // Profit = package commission + extras commission, matching the saved deal.
  const totalProfit = formTotalProfit(commission, {
    transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations,
  });

  const netCommission = Number(commission) || 0;
  const currentDiscount = Number(discount) || 0;
  const currentServiceCharge = Number(serviceCharge) || 0;
  const grossCommission = round2(netCommission + currentDiscount - currentServiceCharge);
  // Extras not marked "Included in package" add their cost to what the customer pays.
  const extrasCost = extrasCustomerTotal({
    transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations,
  });
  const finalTotal = (Number(price) || 0) - currentDiscount + currentServiceCharge + extrasCost;

  const perPerson = Number(pricePerPerson) || 0;

  // What the user is typing into the gross-commission box. Held as text while
  // the box has focus so a trailing "." or "0" isn't eaten by the re-render
  // that follows every keystroke (the box shows a value derived from the form).
  const [grossDraft, setGrossDraft] = useState<string | null>(null);

  const handleGrossCommissionChange = (raw: string) => {
    setGrossDraft(raw);
    const gross = parseFloat(raw) || 0;
    setValue("commission", round2(gross - currentDiscount + currentServiceCharge), {
      shouldValidate: true,
      shouldDirty: true,
    });
  };

  const handlePriceFieldChange = (field: PricingField, raw: string, onChange: (v: unknown) => void) => {
    // Snapshot BEFORE the field updates so the no-operator path can diff the
    // old and new discount / service charge.
    const operatorId = getValues("tourOperatorId");
    const op = operatorId ? tourOperatorsData?.find((o: { id: string }) => o.id === operatorId) : undefined;
    const result = recomputePricing(field, parseFloat(raw) || 0, {
      price: Number(getValues("price")) || 0,
      discount: Number(getValues("discount")) || 0,
      serviceCharge: Number(getValues("serviceCharge")) || 0,
      commission: Number(getValues("commission")) || 0,
      adults: Number(getValues("passengersAdults")) || 0,
      children: Number(getValues("passengersChildren")) || 0,
      operatorCommissionPct: operatorCommissionPct(op),
      extrasTotal: extrasCustomerTotal(getValues()),
    });
    onChange(raw);
    if (result.commission != null) {
      setValue("commission", result.commission, { shouldValidate: true, shouldDirty: true });
    }
    setValue("pricePerPerson", result.pricePerPerson);
  };

  const [priceField, discountField, serviceChargeField] = PRICE_FIELDS;

  const renderPriceField = ({ name, label }: { name: PricingField; label: string }) => (
    <FormField
      key={name}
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="space-y-0">
          <FormLabel className={fmLabelClass}>{label}</FormLabel>
          <FormControl>
            <PoundInput
              {...field}
              prefix={PREFIX[name]}
              onChange={(e) => handlePriceFieldChange(name, e.target.value, field.onChange)}
              data-testid={`drawer-costing-${name}`}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const dealPerPerson = totalPerTraveller(price, dealAdults, dealChildren);
  if (priceOnly) {
    return (
      <FormSection
        id={formSectionDomId("costings")}
        title="Price"
        icon={<PoundSterling size={16} color="#D97706" aria-hidden="true" />}
        data-testid="drawer-section-costings"
      >
        <div className="fm-grid fm-g2">{renderPriceField(priceField)}</div>
        <p className="mt-2.5 text-xs text-[#6B7686]" data-testid="drawer-costing-summary">
          The card shows the price per person: the total divided by the travellers.
          {dealPerPerson !== null ? ` £${dealPerPerson.toFixed(2)} per person.` : ""}
        </p>
      </FormSection>
    );
  }

  return (
    <FormSection
      id={formSectionDomId("costings")}
      title="Costing"
      icon={<PoundSterling size={16} color="#D97706" aria-hidden="true" />}
      right={
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7686]">
          <Lock size={13} aria-hidden="true" /> Only your team sees this
        </span>
      }
      data-testid="drawer-section-costings"
    >
      <div className="fm-grid fm-g5">
        {renderPriceField(priceField)}

        <div>
          <label htmlFor="drawer-costing-gross-commission" className={cn("block", fmLabelClass)}>
            Commission
          </label>
          <PoundInput
            id="drawer-costing-gross-commission"
            value={grossDraft ?? String(grossCommission)}
            onFocus={() => setGrossDraft(String(grossCommission))}
            onBlur={() => setGrossDraft(null)}
            onChange={(e) => handleGrossCommissionChange(e.target.value)}
            data-testid="drawer-costing-commission"
          />
        </div>

        {renderPriceField(discountField)}
        {renderPriceField(serviceChargeField)}

        <div>
          <span className={cn("block", fmLabelClass)}>Total profit</span>
          <div
            className={cn(fmInputClass, "flex items-center border-[#A7F3D0] bg-[#ECFDF5] font-semibold text-[#047857]")}
            data-testid="drawer-total-profit"
          >
            £{totalProfit.toFixed(2)}
          </div>
        </div>
      </div>

      <p className="mt-2.5 text-xs text-[#6B7686]">
        Total profit = commission − discount + service charge.
        {perPerson > 0 ? ` £${perPerson.toFixed(2)} per person.` : ""}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-[#6B7686]" data-testid="drawer-costing-summary">
        <span>
          Final total <span className="font-semibold text-[#1F2937]">£{finalTotal.toFixed(2)}</span>
        </span>
        <span>
          Per person <span className="font-semibold text-[#1F2937]">£{perPerson.toFixed(2)}</span>
        </span>
      </div>
    </FormSection>
  );
}
