import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// Extract literal text without including developer comments or type names.
const sources = new Map();
for (const root of ["apps", "packages"]) {
  for (const project of readdirSync(root)) {
    const dir = join(root, project, "src");
    if (!ts.sys.directoryExists(dir)) continue;
    for (const name of readdirSync(dir, { recursive: true })) {
      if (
        !/\.(tsx?|json|css)$/.test(name) ||
        /\.(test|spec|d)\.tsx?$/.test(name)
      )
        continue;
      const path = join(dir, name).replaceAll("\\", "/");
      const source = readFileSync(path, "utf8");
      function collect(text) {
        // Ma Shan Zheng lacks 語. This native language option uses the system font.
        if (
          path === "apps/web/src/components/AudioSettings.tsx" &&
          text.trim() === "日本語 · 日语"
        )
          return;
        for (const char of text.match(/\p{Unified_Ideograph}/gu) ?? [])
          if (!sources.has(char)) sources.set(char, path);
      }
      function visit(node) {
        if (
          ts.isStringLiteralLike(node) ||
          ts.isTemplateLiteralToken(node) ||
          ts.isJsxText(node)
        )
          collect(node.text);
        ts.forEachChild(node, visit);
      }
      if (name.endsWith(".css"))
        collect(source.replace(/\/\*[\s\S]*?\*\//g, ""));
      else visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest));
    }
  }
}
console.log(JSON.stringify(Object.fromEntries(sources)));
