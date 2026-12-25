import { ROLE_BY_ID } from "../../../packages/rules/src/data.ts";
import { isExtraRole } from "../../../packages/rules/src/fan/index.ts";
export function roleCardBack(seat: number, roleId: string) {
  return ROLE_BY_ID[roleId]?.operative || isExtraRole(roleId)
    ? "/assets/role-back-rhodes.webp"
    : `/assets/role-back-${Math.max(0, Math.min(3, seat))}.webp`;
}
