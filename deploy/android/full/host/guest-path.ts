/** Forward only canonical, room-scoped paths. The query is not part of the route. */
export function guestRoomPath(url: string, room: string) {
  const path = url.split("?", 1)[0];
  const root = "/api/rooms/" + room;
  if (path !== root && !path.startsWith(root + "/")) return false;
  if (!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) return false;
  return new URL(url, "http://localhost").pathname === path;
}
