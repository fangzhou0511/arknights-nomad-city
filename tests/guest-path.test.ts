import { it, expect } from "vitest";
import { guestRoomPath } from "../deploy/android/full/host/guest-path.ts";
const root = "/api/rooms/ABC123";
it("只转发当前房间的规范路径", () => {
  for (const tail of ["", "/join", "/history?from=1", "/saves/ab-c_1"])
    expect(guestRoomPath(root + tail, "ABC123")).toBe(true);
  for (const tail of [
    "4",
    "/../other",
    "/%2e%2e/other",
    "/a\\b",
    "//a",
    "/%2F",
    "/./a",
    "/a#b",
  ])
    expect(guestRoomPath(root + tail, "ABC123")).toBe(false);
});
