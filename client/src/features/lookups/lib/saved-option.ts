export interface PickerOption {
  value: string;
  label: string;
}

/**
 * Room type is stored as free text on quotes and bookings, so a saved value may match no row in the list (renamed,
 * hidden, or typed by hand). Keep it in the picker as its own option so the saved text still shows.
 */
export function withSavedOption(options: PickerOption[], saved: string | null | undefined): PickerOption[] {
  const text = (saved ?? "").trim();
  if (!text) return options;
  const wanted = text.toLowerCase();
  const known = options.some((o) => o.value === saved || o.value.toLowerCase() === wanted || o.label.trim().toLowerCase() === wanted);
  return known ? options : [{ value: saved ?? text, label: text }, ...options];
}
