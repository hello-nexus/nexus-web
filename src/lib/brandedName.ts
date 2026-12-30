/** A device's display name: brand then model, the brand not repeated when the name already starts with it (case-insensitive, whole word). */
export function brandedName(brand: string | null | undefined, name: string): string {
  const model = name.trim();
  const b = brand?.trim();
  if (!b) return model;
  const head = model.slice(0, b.length);
  const next = model.charAt(b.length);
  if (head.toLowerCase() === b.toLowerCase() && !/[\p{L}\p{N}]/u.test(next)) return model;
  return model ? `${b} ${model}` : b;
}
