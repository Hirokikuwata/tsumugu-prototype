/**
 * Feature flag for the family bridge. When off, nothing family-related is visible
 * and every family route answers 404, so the existing app behaves exactly as before.
 */
export function isFamilyBridgeEnabled(): boolean {
  const v = process.env.FAMILY_BRIDGE_ENABLED?.trim().toLowerCase();
  return v === "true" || v === "1" || v === "on";
}
