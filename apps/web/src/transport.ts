// On the web the same paths and legacy seat keys remain in use. On desktop
// each configured platform has its own namespace, even after a server switch.
const path = typeof location === "undefined" ? "" : location.pathname;
export const clientRoot =
  /^\/(local|online\/[a-f0-9]{16})(?=\/|$)/.exec(path)?.[0] ?? "";
export const online = clientRoot.startsWith("/online/");
// Packaged local tables can use built-in cards without creating workshop entries.
export const bundledFans = !online && import.meta.env?.VITE_BUNDLED_FANS === "1";
export const prefix = online ? clientRoot : "";
export const homePath = (target: string) => clientRoot + target;
export function roomCode() {
  return (
    /^\/room\/([A-Z0-9]{6})$/i
      .exec(location.pathname.slice(clientRoot.length))?.[1]
      .toUpperCase() ?? ""
  );
}
export const storageKey = (key: string) =>
  online ? "nomad:" + prefix + ":" + key : key;
export const gameFetch = (path: string, init?: RequestInit) =>
  fetch(prefix + path, init);
let invitationBase = "";
export function setPlatformUrl(value: string) {
  invitationBase = value;
}
export function shareAddress(room: string) {
  return (online ? invitationBase : location.origin) + "/room/" + room;
}
