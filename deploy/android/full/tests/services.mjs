// Exercise the same three phone server files and scheduling hooks as build-web.mjs.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { withPhoneTree } from "../source-tree.mjs";

await withPhoneTree(
  async (work, stamp) => {
    console.log("Rules", stamp.rules);
    for (const suite of ["V66服务", "V67服务", "V68服务"]) {
      console.log("==", suite);
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL("./" + suite + ".mjs", import.meta.url)), work],
        { stdio: "inherit" },
      );
    }
  },
  { includePublic: false },
);
