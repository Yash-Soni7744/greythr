export function isAuthorizedPasscode(request: Request): boolean {
  const expected = process.env.APP_PASSCODE?.trim();
  if (!expected) return true;
  const provided = request.headers.get("x-passcode")?.trim() ?? "";
  return provided === expected;
}
