import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useAirports } from "@/features/airport";
import { useCreateTravelRow, useDeleteTravelRow, useTravelTypes, useUpdateTravelRow } from "../api/use-travel-data";
import {
  ENTITY_FOR_LEVEL,
  LEVEL_NAMES,
  duplicateName,
  inUseMessage,
  isInUseError,
  requestErrorMessage,
} from "../lib/travel-data";
import { placePayload, type PlacePayload } from "../lib/place-forms";
import type { EditorModel, PlaceForm, TravelInUseError, TravelPlaceLevel } from "../types";
import { CARD_CLASS, Chip, INPUT_CLASS, LevelPill, TravelSwitch } from "./travel-ui";

export interface PlaceEditorProps {
  canEdit: boolean;
  model: EditorModel;
  onNotice: (text: string, kind: "ok" | "warn") => void;
  /** A row was created or saved; `created` rows should become the selection. */
  onSaved: (level: TravelPlaceLevel, id: string, name: string, created: boolean) => void;
  /** The row was deleted (or, with hidden, hidden instead). */
  onRemoved: (level: TravelPlaceLevel, id: string, hidden: boolean) => void;
}

interface FieldDef {
  key: keyof PlaceForm;
  label: string;
  help: string;
  placeholder: string;
}

const FIELDS: Record<TravelPlaceLevel, FieldDef[]> = {
  country: [
    { key: "name", label: "Country name", help: "", placeholder: "e.g. Spain" },
    { key: "code", label: "Country code", help: "Two letters, used for flags and passports", placeholder: "ES" },
    { key: "currency", label: "Currency", help: "Currency code", placeholder: "EUR" },
    { key: "passportRule", label: "Passport rule", help: "Shown to agents when they check passports", placeholder: "3 months after you leave" },
  ],
  destination: [
    { key: "name", label: "Destination name", help: "An island, region or city", placeholder: "e.g. Lanzarote" },
    { key: "type", label: "Type", help: "e.g. Beach, city, ski", placeholder: "Beach" },
  ],
  resort: [
    { key: "name", label: "Resort name", help: "", placeholder: "e.g. Puerto del Carmen" },
    { key: "transferMinutes", label: "Transfer from the airport, minutes", help: "Shown on quotes", placeholder: "25" },
  ],
  hotel: [{ key: "name", label: "Hotel name", help: "As the tour operator spells it", placeholder: "e.g. Hotel Playa Sol" }],
};

function AirportPicker({ selected, canEdit, onChange }: { selected: string[]; canEdit: boolean; onChange: (ids: string[]) => void }) {
  const { data: airports = [] } = useAirports();
  const byId = new Map(airports.map((a) => [a.id, a]));
  const options = airports.filter((a) => !selected.includes(a.id)).sort((a, b) => a.airport_code.localeCompare(b.airport_code));
  return (
    <div data-testid="editor-airports">
      <div className="mb-1.5 text-xs font-semibold">Airports</div>
      <div className="flex flex-wrap gap-1.5">
        {selected.length === 0 ? <span className="text-xs text-[#4B5563]">No airports linked.</span> : null}
        {selected.map((id) => {
          const a = byId.get(id);
          const label = a ? a.airport_code : "…";
          return canEdit ? (
            <button
              key={id}
              type="button"
              onClick={() => onChange(selected.filter((x) => x !== id))}
              aria-label={`Remove airport ${label}`}
              title={a?.airport_name}
              data-testid={`chip-airport-${label}`}
              className="min-h-8 cursor-pointer rounded-full border border-[#1F2D44] bg-[#1F2D44] px-3 text-xs font-semibold text-white"
            >
              {label} ×
            </button>
          ) : (
            <span key={id} title={a?.airport_name} className="rounded-full border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#374151]">
              {label}
            </span>
          );
        })}
      </div>
      {canEdit ? (
        <select
          aria-label="Add an airport"
          value=""
          onChange={(e) => e.target.value && onChange([...selected, e.target.value])}
          data-testid="select-add-airport"
          className={cn(INPUT_CLASS, "mt-2 w-full")}
        >
          <option value="">Add an airport…</option>
          {options.map((a) => (
            <option key={a.id} value={a.id}>
              {a.airport_code} · {a.airport_name}
            </option>
          ))}
        </select>
      ) : null}
      <span className="mt-1 block text-[11px] text-[#4B5563]">Airports agents fly from or to for this destination</span>
    </div>
  );
}

function HotelPickers({ form, canEdit, set }: { form: PlaceForm; canEdit: boolean; set: (patch: Partial<PlaceForm>) => void }) {
  const boards = useTravelTypes("board-basis");
  const rooms = useTravelTypes("room-types");
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  // Shown: the types agents can pick, plus any this hotel already ticks (even if hidden since).
  const shown = (rows: typeof boards.data, ticked: string[]) => (rows ?? []).filter((r) => r.isActive || ticked.includes(r.id));
  return (
    <div className="flex flex-col gap-3" data-testid="editor-hotel-fields">
      <div>
        <div className="mb-1.5 text-xs font-semibold">Star rating</div>
        <div role="group" aria-label="Star rating" className="flex gap-1">
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <Chip key={n} on={form.stars === n} disabled={!canEdit} onClick={() => set({ stars: n })} testId={`chip-stars-${n}`}>
              {n ? `${n}★` : "None"}
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1.5 text-xs font-semibold">Board types offered</div>
        <div className="flex flex-wrap gap-1.5">
          {shown(boards.data, form.boardBasisIds).map((b) => (
            <Chip
              key={b.id}
              on={form.boardBasisIds.includes(b.id)}
              disabled={!canEdit}
              onClick={() => set({ boardBasisIds: toggle(form.boardBasisIds, b.id) })}
              testId={`chip-board-${b.id}`}
            >
              {b.name}
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1.5 text-xs font-semibold">Room types</div>
        <div className="flex flex-wrap gap-1.5">
          {shown(rooms.data, form.roomTypeIds).map((r) => (
            <Chip
              key={r.id}
              on={form.roomTypeIds.includes(r.id)}
              disabled={!canEdit}
              onClick={() => set({ roomTypeIds: toggle(form.roomTypeIds, r.id) })}
              testId={`chip-room-${r.id}`}
            >
              {r.name}
            </Chip>
          ))}
        </div>
      </div>
    </div>
  );
}

export function PlaceEditor({ canEdit, model, onNotice, onSaved, onRemoved }: PlaceEditorProps) {
  const { level, id, initial } = model;
  const adding = id === null;
  const [form, setForm] = useState<PlaceForm>(initial);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [blocked, setBlocked] = useState<TravelInUseError | null>(null);
  const create = useCreateTravelRow();
  const update = useUpdateTravelRow();
  const remove = useDeleteTravelRow();
  const busy = create.isPending || update.isPending || remove.isPending;
  const entity = ENTITY_FOR_LEVEL[level];

  // Start again from the saved data whenever the selection or the saved row changes.
  useEffect(() => {
    setForm(model.initial);
    setError("");
    setConfirming(false);
    setBlocked(null);
  }, [model.resetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<PlaceForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError("");
  };

  const submit = async (payload: PlacePayload): Promise<string> => {
    if (id) {
      await update.mutateAsync({ entity, id, body: payload.body });
      return id;
    }
    return (await create.mutateAsync({ entity, body: payload.body })).id;
  };

  const save = async () => {
    const dup = duplicateName(form.name, model.siblings, id ?? undefined);
    if (dup) {
      setError(`There’s already a ${LEVEL_NAMES[level].one.toLowerCase()} called ${dup} here.`);
      return;
    }
    const built = placePayload(level, form, model.parentId);
    if (!built.ok) {
      setError(built.error);
      return;
    }
    try {
      const savedId = await submit(built.payload);
      const name = form.name.trim();
      onNotice(adding ? `${name} added.` : `${name} saved.`, "ok");
      onSaved(level, savedId, name, adding);
    } catch (e) {
      setError(requestErrorMessage(e, "Couldn’t save. Try again."));
    }
  };

  const hide = async () => {
    if (!id) return;
    try {
      await update.mutateAsync({ entity, id, body: { is_active: false } });
      onNotice(`${form.name} hidden. Agents can’t pick it for new quotes.`, "ok");
      onRemoved(level, id, true);
    } catch (e) {
      setError(requestErrorMessage(e, "Couldn’t hide it. Try again."));
    }
  };

  const del = async () => {
    if (!id) return;
    const known = model.inUse || blocked !== null;
    if (!confirming) {
      setConfirming(true);
      setError(
        known
          ? "This has places or deals using it, so it can’t be deleted. You can hide it so agents can’t pick it."
          : `Delete ${form.name}? This can’t be undone.`,
      );
      return;
    }
    if (known) {
      await hide();
      return;
    }
    try {
      await remove.mutateAsync({ entity, id });
      onNotice(`${form.name} deleted.`, "ok");
      onRemoved(level, id, false);
    } catch (e) {
      if (isInUseError(e)) {
        setBlocked(e.data);
        setError(inUseMessage(form.name, e.data));
        return;
      }
      setError(requestErrorMessage(e, "Couldn’t delete. Try again."));
    }
  };

  const inUse = model.inUse || blocked !== null;
  const delLabel = confirming ? (inUse ? "Hide it instead" : "Yes, delete") : "Delete";
  const heading = adding ? `New ${LEVEL_NAMES[level].one.toLowerCase()}` : form.name || "Untitled";

  return (
    <aside
      aria-labelledby="travel-editor-heading"
      className={cn(CARD_CLASS, "flex min-w-0 flex-[1_1_340px] flex-col gap-3.5 border-[#FDE68A] p-[18px]")}
      data-testid="travel-editor"
    >
      <div>
        <div className="text-xs text-[#4B5563]" data-testid="text-editor-crumb">{model.crumb}</div>
        <div className="mt-0.5 flex items-center justify-between gap-2.5">
          <h2 id="travel-editor-heading" className="m-0 text-lg font-semibold" data-testid="text-editor-heading">
            {heading}
          </h2>
          <LevelPill level={level} testId="pill-editor-level" />
        </div>
      </div>

      {FIELDS[level].map((f) => (
        <label key={f.key} className="flex flex-col gap-[5px] text-xs font-semibold">
          {f.label}
          <input
            type="text"
            value={String(form[f.key] ?? "")}
            onChange={(e) => set({ [f.key]: e.target.value } as Partial<PlaceForm>)}
            placeholder={canEdit ? f.placeholder : ""}
            readOnly={!canEdit}
            data-testid={`input-${level}-${f.key}`}
            className={INPUT_CLASS}
          />
          {f.help ? <span className="text-[11px] font-normal text-[#4B5563]">{f.help}</span> : null}
        </label>
      ))}

      {level === "destination" ? (
        <AirportPicker selected={form.airportIds} canEdit={canEdit} onChange={(airportIds) => set({ airportIds })} />
      ) : null}
      {level === "hotel" ? <HotelPickers form={form} canEdit={canEdit} set={set} /> : null}

      <div className="flex items-center justify-between gap-2.5 rounded-xl bg-[#F8FAFC] px-3 py-2.5">
        <span>
          <b className="text-[13px] font-semibold">Show to agents</b>
          <span className="block text-[11px] text-[#4B5563]">Hidden items stay on old quotes but can’t be picked for new ones</span>
        </span>
        <TravelSwitch checked={form.isActive} label="Show to agents" disabled={!canEdit} onChange={() => set({ isActive: !form.isActive })} testId="switch-editor-active" />
      </div>

      {model.usageText ? (
        <div className="rounded-xl border border-[#EEF1F5] bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#374151]" data-testid="text-editor-usage">
          {model.usageText}
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            data-testid="button-editor-save"
            className="h-11 cursor-pointer rounded-xl border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44] disabled:opacity-60"
          >
            {adding ? `Add ${LEVEL_NAMES[level].one.toLowerCase()}` : "Save changes"}
          </button>
          {!adding ? (
            <button
              type="button"
              onClick={() => void del()}
              disabled={busy}
              data-testid="button-editor-delete"
              className="h-11 cursor-pointer rounded-xl border border-[#FECACA] bg-white px-3.5 font-semibold text-[#B91C1C] disabled:opacity-60"
            >
              {delLabel}
            </button>
          ) : null}
        </div>
      ) : null}
      <span role="status" className="text-xs font-semibold text-[#B91C1C]" data-testid="text-editor-error">
        {error}
      </span>
    </aside>
  );
}
