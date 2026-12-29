// Copy the checked-out sources, including uncommitted AI, workshop and art files.
// The build directory inherits node_modules without a junction or a second install.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { basename, join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const here = dirname(fileURLToPath(import.meta.url));
export const root = fileURLToPath(new URL("../../../", import.meta.url));
export const output = join(root, ".data/android/full-www");

function identify(tree) {
  const hash = createHash("sha256").update("table-1");
  // Keep the V70 handshake byte-for-byte, before adding phone-only edits.
  for (const part of [
    "packages/rules/src",
    "packages/shared",
    "apps/server/src",
  ]) {
    const dir = join(tree, part);
    for (const file of readdirSync(dir, { recursive: true })
      .map(String)
      .sort()) {
      if (!file.endsWith(".ts")) continue;
      hash
        .update(file.replaceAll("\\", "/"))
        .update(readFileSync(join(dir, file), "utf8").replaceAll("\r", ""));
    }
  }
  let commit = "worktree";
  try {
    const git = (...args) =>
      execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    const head = git("rev-parse", "--short", "HEAD");
    commit =
      head +
      (git(
        "status",
        "--porcelain",
        "--",
        "apps",
        "packages",
        "tools",
        "assets",
        "deploy/android/full",
      )
        ? "+worktree"
        : "");
  } catch {
    /* An unpacked source tree is valid too. */
  }
  return {
    rules: hash.digest("hex").slice(0, 12),
    rulesVersion: /RULES_VERSION = "([^"]+)"/.exec(
      readFileSync(join(tree, "packages/rules/src/data.ts"), "utf8"),
    )[1],
    version: JSON.parse(readFileSync(join(tree, "package.json"), "utf8"))
      .version,
    commit,
    at: new Date().toLocaleString("sv-SE").slice(0, 16),
  };
}

export async function withPhoneTree(run, { includePublic = true } = {}) {
  const build = dirname(output);
  for (const dir of [join(root, ".data"), build, output]) {
    if (existsSync(dir) && lstatSync(dir).isSymbolicLink())
      throw Error("Refusing linked output " + dir);
  }
  mkdirSync(build, { recursive: true });
  const work = mkdtempSync(join(build, "full-src-"));
  try {
    for (const name of [
      "package.json",
      "apps/server/src",
      "apps/web",
      "assets",
      "tools",
      "packages",
    ]) {
      cpSync(join(root, name), join(work, name), {
        recursive: true,
        filter(src) {
          const short = relative(root, src).replaceAll("\\", "/");
          if (["node_modules", ".git", "dist"].includes(basename(src)))
            return false;
          if (!includePublic && short === "apps/web/public") return false;
          if (short.endsWith("/fan.zip") || /\/board-\d-hd\.webp$/.test(short))
            return false;
          if (lstatSync(src).isSymbolicLink())
            throw Error("Refusing linked build input " + short);
          return true;
        },
      });
    }
    const stamp = identify(work);
    // Never let git apply discover a surrounding repository or update its index.
    const env = { ...process.env, GIT_CEILING_DIRECTORIES: build };
    for (const key of [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_INDEX_FILE",
      "GIT_COMMON_DIR",
      "GIT_PREFIX",
    ])
      delete env[key];
    execFileSync(
      "git",
      [
        "-c",
        "core.autocrlf=false",
        "apply",
        "--ignore-whitespace",
        "--include=apps/*",
        "--include=packages/*",
        join(here, "phone.patch"),
      ],
      { cwd: work, env, stdio: "inherit" },
    );
    return await run(work, stamp);
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
