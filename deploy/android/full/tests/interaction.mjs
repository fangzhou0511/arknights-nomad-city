// V68 integration suites. Each child creates independent browser profiles.
// Only V68客人.mjs with the explicit --device option ever calls adb.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "../serve.mjs";
import { output } from "../source-tree.mjs";

const suiteRoot = resolve(
  process.argv[2] || join(dirname(output), "interaction"),
);
const server = serve(output);
await once(server, "listening");
try {
  for (const name of ["迁移", "客人", "分享"]) {
    const pictures = join(suiteRoot, name);
    mkdirSync(pictures, { recursive: true });
    const script = fileURLToPath(
      new URL("./V68" + name + ".mjs", import.meta.url),
    );
    const child = spawn(
      process.execPath,
      [script, output, String(server.address().port), pictures + sep],
      {
        windowsHide: true,
        stdio: "inherit",
      },
    );
    console.log("==", name);
    const [code] = await once(child, "exit");
    if (code !== 0) throw Error(name + " test failed");
  }
} finally {
  server.close();
}
