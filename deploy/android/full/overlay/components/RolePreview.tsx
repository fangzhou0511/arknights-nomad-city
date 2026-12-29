import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { roleConflict, roleOrderNote } from "./role-preview.ts";
import "./role-preview.css";

/** Compare orders in the two buttons. In the full action window the same
 * information goes beside the selected action, before its confirmation. */
export function RolePreview({
  game,
  action,
  part,
}: {
  game: PlayerView;
  action: LegalAction;
  part?: "order" | "conflict";
}) {
  const conflict = part !== "order" && roleConflict(game, action);
  const note = part !== "conflict" && roleOrderNote(game, action);
  if (!conflict && !note) return null;
  return (
    <span className="role-preview">
      {conflict && <span className="role-conflict">{conflict}</span>}
      {note && <span className="role-order-note">{note}</span>}
    </span>
  );
}
