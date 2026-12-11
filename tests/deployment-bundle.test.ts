import { readFileSync } from "node:fs";
import { relative, resolve, dirname } from "node:path";
import { expect, it } from "vitest";
import ts from "typescript";

it("Vite 的本地构建依赖同时进入部署包和 Docker 构建阶段", () => {
  const root = resolve(".");
  const parse = (file: string) =>
    ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
  const packaging = parse(resolve("tools/package-deploy.ts"));
  const paths = packaging.statements.flatMap((statement) =>
    ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.flatMap((declaration) =>
          declaration.name.getText(packaging) === "paths" &&
          declaration.initializer &&
          ts.isArrayLiteralExpression(declaration.initializer)
            ? declaration.initializer.elements
                .filter(ts.isStringLiteral)
                .map((value) => value.text)
            : [],
        )
      : [],
  );
  const buildStage = readFileSync("Dockerfile", "utf8").split(/^FROM /m)[1];
  const copied = [...buildStage.matchAll(/^COPY (.+)$/gm)].flatMap((line) =>
    line[1].trim().split(/\s+/).slice(0, -1),
  );
  const covered = (file: string, list: string[]) =>
    list.some(
      (path) => file === path || file.startsWith(path.replace(/\/$/, "") + "/"),
    );
  const pending = [
      resolve("apps/web/vite.config.ts"),
      resolve("apps/web/src/main.tsx"),
    ],
    seen = new Set<string>();
  while (pending.length) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const path = relative(root, file).replaceAll("\\", "/");
    expect(covered(path, paths), `部署包缺少 ${path}`).toBe(true);
    expect(covered(path, copied), `Docker 构建阶段缺少 ${path}`).toBe(true);
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    for (const statement of parse(file).statements) {
      if (
        !(
          ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
        ) ||
        !statement.moduleSpecifier ||
        !ts.isStringLiteral(statement.moduleSpecifier)
      )
        continue;
      const specifier = statement.moduleSpecifier.text;
      if (specifier.startsWith("."))
        pending.push(resolve(dirname(file), specifier.split("?")[0]));
    }
  }
  expect(seen.size).toBeGreaterThan(3);
});
