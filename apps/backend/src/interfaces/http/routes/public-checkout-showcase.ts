import { z } from '@hono/zod-openapi';

const normalizedCode = z.string().regex(/^BBR-[A-Z0-9]{3}$/);
const volumeCodes = z.strictObject({
  'vol-i': z.array(normalizedCode).min(1),
  'vol-ii': z.array(normalizedCode).min(1),
});

export function readShowcaseVolumes(rawMapping: string | undefined, allowedCodes: readonly string[]) {
  if (!rawMapping) return;

  let mapping: unknown;
  try {
    mapping = JSON.parse(rawMapping);
  } catch {
    return;
  }
  const parsed = volumeCodes.safeParse(mapping);
  if (!parsed.success) return;

  const mappedCodes = [...parsed.data['vol-i'], ...parsed.data['vol-ii']];
  const uniqueCodes = new Set(mappedCodes);
  const allowlist = new Set(allowedCodes);
  if (
    uniqueCodes.size !== mappedCodes.length ||
    uniqueCodes.size !== allowlist.size ||
    mappedCodes.some((mappedCode) => !allowlist.has(mappedCode))
  )
    return;

  return parsed.data;
}
