import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { platformBuild } from "../apps/server/src/platform-build.ts";

const root = resolve("apps/web/dist");
const build = platformBuild(root);
if (!build.resources) throw Error("请放入完整资源并先构建网页。");
const output = resolve(".data/releases/client-interface");
mkdirSync(output, { recursive: true });
writeFileSync(
  resolve(output, "build.json"),
  JSON.stringify(build, null, 2) + "\n",
);
copyFileSync(
  resolve(root, "resource-packs/contents.json"),
  resolve(output, "contents.json"),
);
// No Node imports. Use this exact validator from a WebView, including offline mode.
const module = ts.transpileModule(
  readFileSync("packages/shared/platform.ts", "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ES2020,
    },
  },
);
writeFileSync(resolve(output, "platform.mjs"), module.outputText);
copyFileSync("docs/client-platform.md", resolve(output, "README.md"));
console.log("客户端接入文件", output, build.version, build.fingerprint);
