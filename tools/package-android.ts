import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, unzipSync } from "fflate";
import { androidIcons } from "./native-icons.ts";
import { platformBuild } from "../apps/server/src/platform-build.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const android = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const jdk = process.env.JAVA_HOME;
if (!android || !jdk) throw Error("请配置 ANDROID_HOME 和 JAVA_HOME");
const bin = join(jdk, "bin");
const bt = join(
  android,
  "build-tools",
  process.env.NOMAD_BUILD_TOOLS || "36.0.0",
);
const jar = join(android, "platforms", "android-36", "android.jar");
const exe = process.platform === "win32" ? ".exe" : "";
const java = join(bin, "java" + exe);
const aapt = join(bt, "aapt2" + exe);
for (const name of [
  aapt,
  jar,
  java,
  join(bin, "javac" + exe),
  join(bt, "lib/d8.jar"),
  join(bt, "lib/apksigner.jar"),
])
  if (!existsSync(name)) throw Error("缺少构建工具 " + name);
const { version } = JSON.parse(readFileSync("package.json", "utf8")) as {
  version: string;
};
const [major, minor, patch] = version.split(".").map(Number);
const code = major * 1000000 + minor * 1000 + patch;
if (
  !Number.isSafeInteger(code) ||
  minor > 999 ||
  patch > 999 ||
  code < 1 ||
  code > 2100000000
)
  throw Error("无效的安卓版本号");
const releases = resolve(".data/releases");
mkdirSync(releases, { recursive: true });
const stage = mkdtempSync(join(releases, "android-stage-"));
const file = (name: string) => join(stage, name);
const run = (cmd: string, args: string[], env = process.env) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error(basename(cmd) + " 执行失败");
};
run(process.execPath, [
  "node_modules/vite/bin/vite.js",
  "build",
  "--mode",
  "android",
  "--config",
  "apps/web/vite.config.ts",
  "--outDir",
  file("web"),
]);
const build = platformBuild(file("web"));
if (!build.resources) throw Error("缺少完整资源，请先恢复本地素材。");
// The APK already contains each resource at its canonical path.
writeFileSync(file("web/resource-packs/current.json"), "null");
cpSync("deploy/android/res", file("res"), { recursive: true });
const icons = androidIcons("apps/web/public");
for (const [name, body] of icons) {
  const target = file("res/" + name);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, body);
}
run(aapt, ["compile", "--dir", file("res"), "-o", file("resources.zip")]);
run(aapt, [
  "link",
  "-o",
  file("base.apk"),
  "-I",
  jar,
  "--manifest",
  "deploy/android/AndroidManifest.xml",
  "--version-code",
  String(code),
  "--version-name",
  version,
  file("resources.zip"),
]);
mkdirSync(file("classes"));
run(join(bin, "javac" + exe), [
  "-encoding",
  "UTF-8",
  "-source",
  "8",
  "-target",
  "8",
  "-bootclasspath",
  jar,
  "-d",
  file("classes"),
  "deploy/android/MainActivity.java",
]);
const classes = join(file("classes"), "cn/nomadcity/pioneer");
run(java, [
  "-cp",
  join(bt, "lib/d8.jar"),
  "com.android.tools.r8.D8",
  "--min-api",
  "26",
  "--lib",
  jar,
  "--output",
  stage,
  ...readdirSync(classes)
    .filter((s) => s.endsWith(".class"))
    .map((s) => join(classes, s)),
]);
const entries = unzipSync(readFileSync(file("base.apk")));
entries["classes.dex"] = readFileSync(file("classes.dex"));
function addWeb(directory: string) {
  for (const item of readdirSync(file(directory), { withFileTypes: true })) {
    const relative = directory + "/" + item.name;
    if (item.isDirectory()) addWeb(relative);
    else if (item.isFile())
      entries["assets/" + relative] = readFileSync(file(relative));
  }
}
addWeb("web");
writeFileSync(file("unsigned.apk"), zipSync(entries, { level: 0 }));
run(join(bt, "zipalign" + exe), [
  "-p",
  "4",
  file("unsigned.apk"),
  file("aligned.apk"),
]);

// A stable key for this independent application ID. Never use another project's
// debug key, and never silently rotate a partially copied signing directory.
const git = spawnSync(
  "git",
  ["rev-parse", "--path-format=absolute", "--git-common-dir"],
  { cwd: root, encoding: "utf8" },
);
const repository = git.status === 0 ? dirname(git.stdout.trim()) : root;
const personal = resolve(
  process.env.NOMAD_ANDROID_KEY_DIR ||
    join(repository, ".data/private/pioneer"),
);
const store = join(personal, "pioneer.p12"),
  pass = join(personal, "key.pass");
const first = !existsSync(personal);
if (first) {
  mkdirSync(personal, { recursive: true, mode: 0o700 });
  writeFileSync(pass, randomBytes(36).toString("hex"), {
    mode: 0o600,
    flag: "wx",
  });
}
if (!existsSync(pass) || (!first && !existsSync(store)))
  throw Error("请恢复此应用原有的签名目录");
const env = {
  ...process.env,
  NOMAD_LOCAL_SIGN: readFileSync(pass, "utf8").trim(),
};
if (first)
  run(
    join(bin, "keytool" + exe),
    [
      "-genkeypair",
      "-keystore",
      store,
      "-storetype",
      "PKCS12",
      "-storepass:env",
      "NOMAD_LOCAL_SIGN",
      "-keypass:env",
      "NOMAD_LOCAL_SIGN",
      "-keyalg",
      "RSA",
      "-keysize",
      "3072",
      "-alias",
      "pioneer",
      "-dname",
      "CN=Nomad City Pioneer",
      "-validity",
      "12000",
    ],
    env,
  );
const signer = ["-jar", join(bt, "lib/apksigner.jar")];
const signed = file("signed.apk");
run(
  java,
  [
    ...signer,
    "sign",
    "--ks",
    store,
    "--ks-key-alias",
    "pioneer",
    "--ks-pass",
    "env:NOMAD_LOCAL_SIGN",
    "--out",
    signed,
    file("aligned.apk"),
  ],
  env,
);
run(java, [...signer, "verify", "--verbose", "--print-certs", signed]);
run(join(bt, "zipalign" + exe), ["-c", "4", signed]);
const bytes = readFileSync(signed);
const finished = unzipSync(bytes);
for (const [name, body] of Object.entries(entries)) {
  if (!finished[name] || !Buffer.from(finished[name]).equals(body))
    throw Error("签名后文件不符 " + name);
}
const apk = join(releases, "nomad-city-105-v" + version + ".apk");
const sum = createHash("sha256").update(bytes).digest("hex");
writeFileSync(apk, bytes);
writeFileSync(apk + ".sha256", sum + "  " + basename(apk) + "\n");
console.log(apk, "SHA256", sum, "\n", stage);
