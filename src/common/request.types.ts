export type TenantRequest = Request & {
  rawBody?: Buffer;
};

export function requireHeader(
  value: string | string[] | undefined,
  name: string,
): string {
  if (!value || Array.isArray(value)) {
    throw new Error(`Missing ${name}`);
  }
  return value;
}
