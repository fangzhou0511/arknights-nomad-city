// Build a separate, debug-signed offline preview with the Android SDK and JDK.
//   node deploy/android/build-apk.mjs [--self-test] [--web <dir>] [--out <file.apk>]
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    "self-test": { type: "boolean" },
    web: { type: "string" },
    out: { type: "string" },
  },
});
const test = values["self-test"];
const source = join(import.meta.dirname, "native");
const root = resolve(import.meta.dirname, "../..");
const data = join(root, ".data/android");
const web = test
  ? join(source, "test/www")
  : resolve(values.web ?? join(data, "www"));
const out = test
  ? join(data, "shell-test.apk")
  : resolve(values.out ?? join(data, "nomad-preview.apk"));
const env = process.env;
const exe = (name) => name + (process.platform === "win32" ? ".exe" : "");
const run = (file, ...args) =>
  execFileSync(file, args, {
    stdio: ["ignore", "pipe", "inherit"],
    windowsHide: true,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });

function required(path, hint) {
  if (!statSync(path, { throwIfNoEntry: false })?.isFile())
    throw Error("找不到 " + path + "。请检查 " + hint);
  return path;
}

function latest(sdk, group, pattern, hint) {
  if (!sdk) throw Error("请设置 ANDROID_HOME 或 " + hint);
  const dir = join(sdk, group);
  const name = existsSync(dir)
    ? readdirSync(dir)
        .filter((v) => pattern.test(v))
        .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0]
    : undefined;
  if (!name) throw Error("请安装 " + group + " 或设置 " + hint);
  return join(dir, name);
}

function toolchain() {
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
  const tools =
    env.ANDROID_BUILD_TOOLS ||
    latest(sdk, "build-tools", /^\d+\.\d+\.\d+$/, "ANDROID_BUILD_TOOLS");
  const platform = required(
    env.ANDROID_JAR ||
      join(
        latest(sdk, "platforms", /^android-\d+$/, "ANDROID_JAR"),
        "android.jar",
      ),
    "ANDROID_JAR (API 35+)",
  );
  const tool = (name) => required(join(tools, name), "ANDROID_BUILD_TOOLS");
  const aapt = tool(exe("aapt2"));
  const align = tool(exe("zipalign"));
  const d8 = tool("lib/d8.jar");
  const signer = tool("lib/apksigner.jar");
  let home = env.JAVA_HOME;
  if (!home) {
    const found = spawnSync(
      exe("java"),
      ["-XshowSettings:properties", "-version"],
      {
        encoding: "utf8",
        windowsHide: true,
        timeout: 10000,
      },
    );
    home = found.stderr?.match(/java\.home = (.+)/)?.[1].trim();
  }
  if (!home) throw Error("请安装 JDK 17 或更高版本并设置 JAVA_HOME");
  const jdk = (name) =>
    required(join(home, "bin", exe(name)), "JAVA_HOME (JDK 17+)");
  return {
    aapt,
    align,
    d8,
    signer,
    platform,
    java: jdk("java"),
    javac: jdk("javac"),
    jar: jdk("jar"),
    keytool: jdk("keytool"),
  };
}

// Persist only this checkout's preview identity so a later debug build can upgrade it.
function debugKey(keytool) {
  const dir = join(data, "debug");
  const key = join(dir, "preview.p12");
  const pass = join(dir, "preview.pass");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existsSync(key)) {
    if (!existsSync(pass))
      writeFileSync(pass, randomBytes(24).toString("hex"), {
        flag: "wx",
        mode: 0o600,
      });
    run(
      keytool,
      "-J-Duser.language=en",
      "-genkeypair",
      "-storetype",
      "PKCS12",
      "-keystore",
      key,
      "-storepass:file",
      pass,
      "-alias",
      "preview",
      "-keyalg",
      "RSA",
      "-keysize",
      "2048",
      "-validity",
      "10000",
      "-dname",
      "CN=Nomad City Preview",
    );
  }
  required(pass, "预览签名目录");
  return { key, pass };
}

function build() {
  if (test && (values.web || values.out))
    throw Error("--self-test 固定使用独立测试网页和输出目录");
  const entries = ["index.html", "offline/page.js", "offline/server.js"];
  if (!test) entries.push("offline/bot.js");
  for (const entry of entries)
    required(join(web, entry), "网页构建结果或 --web 目录");
  if (!out.endsWith(".apk")) throw Error("--out 必须指定 .apk 文件");
  for (const path of [dirname(data), data, join(data, "debug"), out])
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error("拒绝使用符号链接输出 " + path);
  const { aapt, align, d8, signer, platform, java, javac, jar, keytool } =
    toolchain();
  const { version } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const work = mkdtempSync(join(tmpdir(), "nomad-preview-"));
  const at = (file) => join(work, file);
  try {
    const classes = at("classes");
    const dex = at("dex");
    mkdirSync(classes);
    mkdirSync(dex);
    copyFileSync(
      join(source, "AndroidManifest.xml"),
      at("AndroidManifest.xml"),
    );
    cpSync(web, at("assets/www"), {
      recursive: true,
      filter(file) {
        if (
          lstatSync(file).isSymbolicLink() ||
          /^(\.|.*\.(p12|pfx|jks|key|pem|pass|keystore|apk|sqlite)$)/i.test(
            basename(file),
          )
        )
          throw Error("拒绝打包链接、隐藏文件或非网页数据 " + file);
        return true;
      },
    });
    run(
      aapt,
      "link",
      "-o",
      at("base.apk"),
      "-I",
      platform,
      "--manifest",
      at("AndroidManifest.xml"),
      "--min-sdk-version",
      "26",
      "--target-sdk-version",
      "35",
      "--version-name",
      version + "-preview",
      "--version-code",
      "1",
      "--debug-mode",
    );
    const compile = [
      "-J-Duser.language=en",
      "-encoding",
      "UTF-8",
      "--release",
      "11",
      "-d",
      classes,
    ];
    run(
      javac,
      ...compile,
      "-cp",
      platform,
      join(source, "src/LocalAssets.java"),
      join(source, "src/MainActivity.java"),
    );
    if (test) {
      run(
        javac,
        "--release",
        "11",
        "-encoding",
        "UTF-8",
        "-cp",
        classes,
        "-d",
        work,
        join(source, "test/LocalAssetsTest.java"),
      );
      console.log(
        run(
          java,
          "-cp",
          [work, classes].join(delimiter),
          "cn.nomadcity.preview.LocalAssetsTest",
        ).trim(),
      );
    }
    const pkg = join(classes, "cn/nomadcity/preview");
    run(
      java,
      "-cp",
      d8,
      "com.android.tools.r8.D8",
      "--release",
      "--min-api",
      "26",
      "--lib",
      platform,
      "--output",
      dex,
      ...readdirSync(pkg)
        .filter((name) => name.endsWith(".class"))
        .map((name) => join(pkg, name)),
    );
    // jar keeps forward slashes in asset names on Windows. Store media uncompressed.
    run(
      jar,
      "-u",
      "-0",
      "-M",
      "-f",
      at("base.apk"),
      "-C",
      dex,
      "classes.dex",
      "-C",
      work,
      "assets",
    );
    run(align, "-f", "4", at("base.apk"), at("aligned.apk"));
    const { key, pass } = debugKey(keytool);
    const apk = at("signed.apk");
    run(
      java,
      "-jar",
      signer,
      "sign",
      "--ks",
      key,
      "--ks-key-alias",
      "preview",
      "--ks-pass",
      "file:" + pass,
      "--out",
      apk,
      at("aligned.apk"),
    );
    const verification = run(
      java,
      "-jar",
      signer,
      "verify",
      "--verbose",
      "--print-certs",
      apk,
    );
    const manifest = run(aapt, "dump", "badging", apk);
    if (
      !manifest.includes("package: name='cn.nomadcity.preview'") ||
      !manifest.includes(
        "launchable-activity: name='cn.nomadcity.preview.MainActivity'",
      ) ||
      !manifest.includes("application-debuggable") ||
      /uses-permission/.test(run(aapt, "dump", "permissions", apk))
    )
      throw Error("APK 包名、入口、调试标志或权限检查失败");
    run(align, "-c", "4", apk);
    const files = new Set(run(jar, "tf", apk).split(/\r?\n/));
    for (const name of [
      "classes.dex",
      ...entries.map((file) => "assets/www/" + file),
    ]) {
      if (!files.has(name)) throw Error("APK 缺少 " + name);
    }
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(apk, out);
    console.log(
      manifest
        .split(/\r?\n/)
        .filter((v) =>
          /^(package:|application:|minSdkVersion:|sdkVersion:|targetSdkVersion:|launchable-activity:|application-debuggable)/.test(
            v,
          ),
        )
        .join("\n"),
    );
    console.log(
      "No permissions. ZIP alignment, dex and local entry points verified.",
    );
    console.log(
      verification
        .split(/\r?\n/)
        .filter((v) => /: true$|certificate SHA-256 digest:/.test(v))
        .join("\n"),
    );
    console.log("APK " + out + " (" + statSync(out).size + " bytes)");
  } finally {
    if (
      dirname(work) === resolve(tmpdir()) &&
      basename(work).startsWith("nomad-preview-")
    )
      rmSync(work, { recursive: true, force: true, maxRetries: 4 });
  }
}

try {
  build();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
