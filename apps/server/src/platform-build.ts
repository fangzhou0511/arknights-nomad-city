import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RULES_VERSION } from "../../../packages/rules/src/data.ts";
import { ORIPATHY_RULES_VERSION } from "../../../packages/rules/src/oripathy-data.ts";
import { STATE_SYNC_VERSION } from "../../../packages/shared/state-sync.ts";
import {
  PLATFORM_PROTOCOL,
  type PlatformBuild,
} from "../../../packages/shared/platform.ts";
import { resourceType } from "../../../packages/shared/resource-pack.ts";

const project = fileURLToPath(new URL("../../../", import.meta.url));
const sha = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
const source = (file: string) =>
  readFileSync(join(project, file), "utf8").replaceAll("\r\n", "\n");

function ruleDigest() {
  const rules = "packages/rules/src";
  const paths = readdirSync(join(project, rules), {
    recursive: true,
    encoding: "utf8",
  })
    .filter((s) => s.endsWith(".ts"))
    .map((s) => rules + "/" + s.replaceAll("\\", "/"));
  paths.push(
    "assets/original-labs.json",
    "packages/shared/fan-cards.ts",
    "packages/shared/state-sync.ts",
  );
  return sha(
    JSON.stringify(paths.sort().map((path) => [path, sha(source(path))])),
  );
}

/** The ZIP hash alone cannot tell if a file has been removed after extraction. */
export function resourceIdentity(root: string): PlatformBuild["resources"] {
  try {
    const { version: archive } = JSON.parse(
      readFileSync(join(root, "resource-packs/current.json"), "utf8"),
    );
    const files = JSON.parse(
      readFileSync(join(root, "resource-packs/contents.json"), "utf8"),
    );
    if (
      !/^[0-9a-f]{64}$/.test(archive) ||
      !Array.isArray(files) ||
      !files.length
    )
      return null;
    for (const [path, wanted] of files) {
      if (typeof path !== "string" || !resourceType(path)) return null;
      const bytes = readFileSync(join(root, path));
      if (
        sha(
          /\.(json|svg)$/i.test(path)
            ? bytes.toString("utf8").replaceAll("\r\n", "\n")
            : bytes,
        ) !== wanted
      )
        return null;
    }
    return { archive, digest: sha(JSON.stringify(files)), files: files.length };
  } catch {
    // A source-only build remains available for the web and for development.
    return null;
  }
}

export function platformBuild(webRoot: string): PlatformBuild {
  return platformIdentity(resourceIdentity(webRoot));
}

export function platformIdentity(
  resources: PlatformBuild["resources"],
): PlatformBuild {
  const { version } = JSON.parse(source("package.json"));
  const data = {
    protocol: PLATFORM_PROTOCOL,
    version,
    stateSync: STATE_SYNC_VERSION,
    rules: {
      founders: RULES_VERSION,
      oripathy: ORIPATHY_RULES_VERSION,
      digest: ruleDigest(),
    },
    resources,
  };
  return { ...data, fingerprint: sha(JSON.stringify(data)) };
}
