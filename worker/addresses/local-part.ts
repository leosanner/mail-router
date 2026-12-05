/** A dot-atom local part: 1–64 characters, no leading, trailing or repeated dots. */
const LOCAL_PART = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;

export function normalizeLocalPart(value: string): string | null {
  const localPart = value.trim().toLowerCase();
  if (localPart.length === 0 || localPart.length > 64) return null;
  return LOCAL_PART.test(localPart) ? localPart : null;
}
