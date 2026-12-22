import { useEffect, useState, type FocusEvent } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCreateTravelRow, useDeleteTravelRow, useTravelTypes, useUpdateTravelRow } from "../api/use-travel-data";
import { ENTITY_FOR_TYPE, TYPE_LIST_COPY, inUseMessage, isInUseError, requestErrorMessage } from "../lib/travel-data";
import type { TravelTypeKind, TravelTypeRow } from "../types";
import { CARD_CLASS, StatusPill, TravelSwitch } from "./travel-ui";

interface TypeListProps {
  kind: TravelTypeKind;
  canEdit: boolean;
  onNotice: (text: string, kind: "ok" | "warn") => void;
}

interface Values {
  code: string;
  name: string;
  description: string;
}

const CELL_INPUT = "box-border h-[38px] w-full rounded-lg border border-[#E3E8EF] bg-white px-2 text-[13px]";

function fromRow(r: TravelTypeRow): Values {
  return { code: r.code ?? "", name: r.name, description: r.description ?? "" };
}

function body(kind: TravelTypeKind, v: Values) {
  const name = v.name.trim();
  const code = v.code.trim() === "" ? null : v.code.trim();
  const description = v.description.trim() === "" ? null : v.description.trim();
  return kind === "board-basis" ? { type: name, code, description } : { name, code, description };
}

function usedCount(kind: TravelTypeKind, r: TravelTypeRow): number {
  return kind === "package-types" ? r.usage.quotes : r.hotelCount;
}

interface RowProps {
  kind: TravelTypeKind;
  row: TravelTypeRow;
  canEdit: boolean;
  onNotice: TypeListProps["onNotice"];
}

function TypeRow({ kind, row, canEdit, onNotice }: RowProps) {
  const [values, setValues] = useState<Values>(fromRow(row));
  const update = useUpdateTravelRow();
  const remove = useDeleteTravelRow();
  const entity = ENTITY_FOR_TYPE[kind];

  useEffect(() => {
    setValues(fromRow(row));
  }, [row.code, row.name, row.description]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (b: Parameters<typeof update.mutateAsync>[0]["body"], okText?: string) => {
    try {
      await update.mutateAsync({ entity, id: row.id, body: b });
      if (okText) onNotice(okText, "ok");
    } catch (e) {
      setValues(fromRow(row));
      onNotice(requestErrorMessage(e, `Couldn’t save ${row.name}.`), "warn");
    }
  };

  // Save when focus leaves the row (not between its own boxes).
  const onRowBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    const before = fromRow(row);
    if (values.code === before.code && values.name === before.name && values.description === before.description) return;
    if (!values.name.trim()) {
      setValues(before);
      onNotice("A name is needed, so it was put back.", "warn");
      return;
    }
    void patch(body(kind, values), `${values.name.trim()} saved.`);
  };

  const toggle = () =>
    void patch(
      { is_active: !row.isActive },
      `${row.name}${row.isActive ? " hidden. It stays on hotels and old quotes." : " showing again."}`,
    );

  const del = async () => {
    try {
      await remove.mutateAsync({ entity, id: row.id });
      onNotice(`${row.name} deleted.`, "ok");
    } catch (e) {
      if (isInUseError(e)) onNotice(inUseMessage(row.name, e.data), "warn");
      else onNotice(requestErrorMessage(e, `Couldn’t delete ${row.name}.`), "warn");
    }
  };

  const grid = canEdit
    ? "grid-cols-[90px_minmax(0,1.2fr)_minmax(0,2fr)_90px_100px_80px]"
    : "grid-cols-[90px_minmax(0,1.2fr)_minmax(0,2fr)_90px_100px]";

  return (
    <div
      role="row"
      onBlur={canEdit ? onRowBlur : undefined}
      className={cn("grid items-center gap-2.5 border-t border-[#F1F4F8] px-1 py-2", grid)}
      data-testid={`row-type-${row.id}`}
    >
      {canEdit ? (
        <>
          <span role="cell">
            <input
              type="text"
              value={values.code}
              onChange={(e) => setValues({ ...values, code: e.target.value.toUpperCase().slice(0, 4) })}
              aria-label={`Code for ${row.name}`}
              data-testid={`input-type-code-${row.id}`}
              className={cn(CELL_INPUT, "font-mono uppercase")}
            />
          </span>
          <span role="cell">
            <input
              type="text"
              value={values.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
              aria-label={`Name of ${row.code || row.name}`}
              data-testid={`input-type-name-${row.id}`}
              className={cn(CELL_INPUT, "font-semibold")}
            />
          </span>
          <span role="cell">
            <input
              type="text"
              value={values.description}
              onChange={(e) => setValues({ ...values, description: e.target.value })}
              aria-label={`Details for ${row.name}`}
              data-testid={`input-type-description-${row.id}`}
              className={CELL_INPUT}
            />
          </span>
        </>
      ) : (
        <>
          <span role="cell" className="font-mono text-[13px] uppercase" data-testid={`text-type-code-${row.id}`}>{row.code}</span>
          <span role="cell" className="text-[13px] font-semibold" data-testid={`text-type-name-${row.id}`}>{row.name}</span>
          <span role="cell" className="text-[13px] text-[#374151]">{row.description}</span>
        </>
      )}
      <span role="cell" className="text-right text-[13px]" data-testid={`text-type-used-${row.id}`}>{usedCount(kind, row)}</span>
      <span role="cell">
        {canEdit ? (
          <TravelSwitch checked={row.isActive} label={`Show ${row.name}`} onChange={toggle} disabled={update.isPending} testId={`switch-type-${row.id}`} />
        ) : (
          <StatusPill tone={row.isActive ? "complete" : "hidden"} testId={`pill-type-${row.id}`}>{row.isActive ? "Showing" : "Hidden"}</StatusPill>
        )}
      </span>
      {canEdit ? (
        <span role="cell">
          <button
            type="button"
            onClick={() => void del()}
            disabled={remove.isPending}
            aria-label={`Delete ${row.name}`}
            data-testid={`button-delete-type-${row.id}`}
            className="grid h-[38px] w-[38px] cursor-pointer place-items-center rounded-[10px] border border-[#E3E8EF] bg-white text-[#B91C1C]"
          >
            <Trash2 aria-hidden className="h-3.5 w-3.5" />
          </button>
        </span>
      ) : null}
    </div>
  );
}

function DraftRow({ kind, onDone, onNotice }: { kind: TravelTypeKind; onDone: () => void; onNotice: TypeListProps["onNotice"] }) {
  const [values, setValues] = useState<Values>({ code: "", name: "", description: "" });
  const create = useCreateTravelRow();
  const entity = ENTITY_FOR_TYPE[kind];

  const onRowBlur = async (e: FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (create.isPending) return;
    if (!values.name.trim()) {
      if (values.code || values.description) onNotice("Give it a name.", "warn");
      return;
    }
    try {
      await create.mutateAsync({ entity, body: body(kind, values) });
      onNotice(`${values.name.trim()} added.`, "ok");
      onDone();
    } catch (err) {
      onNotice(requestErrorMessage(err, "Couldn’t add it."), "warn");
    }
  };

  return (
    <div
      role="row"
      onBlur={(e) => void onRowBlur(e)}
      className="grid grid-cols-[90px_minmax(0,1.2fr)_minmax(0,2fr)_90px_100px_80px] items-center gap-2.5 border-t border-[#F1F4F8] px-1 py-2"
      data-testid="row-type-new"
    >
      <span role="cell">
        <input
          type="text"
          value={values.code}
          onChange={(e) => setValues({ ...values, code: e.target.value.toUpperCase().slice(0, 4) })}
          aria-label="Code for the new row"
          data-testid="input-type-new-code"
          className={cn(CELL_INPUT, "font-mono uppercase")}
        />
      </span>
      <span role="cell">
        <input
          type="text"
          value={values.name}
          onChange={(e) => setValues({ ...values, name: e.target.value })}
          aria-label="Name of the new row"
          data-testid="input-type-new-name"
          className={cn(CELL_INPUT, "font-semibold")}
        />
      </span>
      <span role="cell">
        <input
          type="text"
          value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })}
          aria-label="Details for the new row"
          data-testid="input-type-new-description"
          className={CELL_INPUT}
        />
      </span>
      <span role="cell" className="text-right text-[13px]">0</span>
      <span role="cell" />
      <span role="cell">
        <button
          type="button"
          onClick={onDone}
          aria-label="Cancel the new row"
          data-testid="button-cancel-type-new"
          className="h-[38px] cursor-pointer rounded-[10px] border border-[#E3E8EF] bg-white px-2 text-xs font-semibold text-[#4B5563]"
        >
          Cancel
        </button>
      </span>
    </div>
  );
}

export function TypeList({ kind, canEdit, onNotice }: TypeListProps) {
  const { data: rows = [], isError, isLoading } = useTravelTypes(kind);
  const [drafts, setDrafts] = useState<number[]>([]);
  const copy = TYPE_LIST_COPY[kind];
  const grid = canEdit
    ? "grid-cols-[90px_minmax(0,1.2fr)_minmax(0,2fr)_90px_100px_80px]"
    : "grid-cols-[90px_minmax(0,1.2fr)_minmax(0,2fr)_90px_100px]";
  const sub = canEdit ? copy.sub : copy.sub.replace(" Type straight into a box to change it.", "");

  return (
    <section
      aria-labelledby="travel-list-title"
      className={cn(CARD_CLASS, "flex flex-col gap-2.5 p-[18px]")}
      data-testid={`travel-type-list-${kind}`}
    >
      <div>
        <h2 id="travel-list-title" className="m-0 text-lg font-semibold">{copy.title}</h2>
        <p className="m-0 mt-0.5 text-[13px] text-[#4B5563]">{sub}</p>
      </div>
      <div role="table" aria-label={copy.title}>
        <div role="row" className={cn("grid gap-2.5 px-1 py-2 text-xs text-[#4B5563]", grid)}>
          <span role="columnheader">Code</span>
          <span role="columnheader">Name</span>
          <span role="columnheader">{copy.extraHead}</span>
          <span role="columnheader" className="text-right">{copy.usedHead}</span>
          <span role="columnheader">Show</span>
          {canEdit ? <span role="columnheader" /> : null}
        </div>
        {isLoading ? <p className="px-1 py-3 text-[13px] text-[#4B5563]">Loading…</p> : null}
        {isError ? <p className="px-1 py-3 text-[13px] font-semibold text-[#B91C1C]" data-testid="text-types-error">Couldn’t load the list. Try again.</p> : null}
        {rows.map((r) => (
          <TypeRow key={r.id} kind={kind} row={r} canEdit={canEdit} onNotice={onNotice} />
        ))}
        {canEdit
          ? drafts.map((d) => (
              <DraftRow key={d} kind={kind} onNotice={onNotice} onDone={() => setDrafts((list) => list.filter((x) => x !== d))} />
            ))
          : null}
      </div>
      {canEdit ? (
        <button
          type="button"
          onClick={() => setDrafts((list) => [...list, Date.now()])}
          data-testid={`button-add-type-${kind}`}
          className="min-h-12 cursor-pointer rounded-xl border-[1.5px] border-dashed border-[#F59E0B] bg-[#FFFBF5] font-semibold text-[#B45309]"
        >
          + Add {copy.one}
        </button>
      ) : null}
    </section>
  );
}
