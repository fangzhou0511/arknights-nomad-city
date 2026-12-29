import { androidIcons } from "../../../tools/native-icons.ts";
import { platformBuild } from "../../../apps/server/src/platform-build.ts";
// Only the self-test APK may use an automatically generated signing key.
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
  },
});
const test = values["self-test"];
const source = join(import.meta.dirname, "native");
const root = resolve(import.meta.dirname, "../../..");
const data = join(root, ".data/android");
const web = join(data, "full-www");
const { version } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
const [major, minor, patch] = version.split(".").map(Number);
const code = major * 1000000 + minor * 1000 + patch;
if (
  !/^\d+\.\d+\.\d+$/.test(version) ||
  !Number.isSafeInteger(code) ||
  code < 1 ||
  code > 2100000000 ||
  minor > 999 ||
  patch > 999
)
  throw Error("安卓版本号无效");
const id = test ? "cn.nomadcity.v71preview" : "cn.nomadcity.expedition";
const out = test
  ? join(data, "full-shell-test.apk")
  : join(root, ".data/releases", "nomad-city-full-v" + version + ".apk");
const icon = join(data, "full-icon.png");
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

function publisherKey() {
  const git = spawnSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd: root, encoding: "utf8", windowsHide: true },
  );
  const repo = git.status === 0 ? dirname(git.stdout.trim()) : root;
  const dir = resolve(
    env.NOMAD_ANDROID_KEY_DIR || join(repo, ".data/private/pioneer"),
  );
  return {
    key: required(join(dir, "pioneer.p12"), "正式签名目录"),
    pass: required(join(dir, "key.pass"), "正式签名目录"),
  };
}

function build() {
  if (!test) {
    const build = platformBuild(web);
    if (
      !build.resources ||
      !readFileSync(join(web, "local/page.js"), "utf8").includes(
        build.fingerprint,
      )
    )
      throw Error("请准备完整的资源并重新构建同版本安卓网页。");
  }
  const entries = ["index.html", "guest.html"];
  if (!test) {
    entries.push(
      "local/page.js",
      "local/server.js",
      "local/guest.js",
      "local/bot.js",
      "local/local.css",
      "audio/music.json",
      "audio/voices.json",
    );
    for (const entry of entries) required(join(web, entry), "V71 增强版网页");
    for (const dir of ["assets", "audio/sfx"]) {
      if (!readdirSync(join(web, dir)).length)
        throw Error("网页素材目录为空 " + dir);
    }
  }
  for (const path of [
    dirname(data),
    data,
    join(data, "debug"),
    join(data, "debug/preview.p12"),
    join(data, "debug/preview.pass"),
    icon,
    out,
  ])
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error("拒绝使用符号链接输出 " + path);
  const { aapt, align, d8, signer, platform, java, javac, jar, keytool } =
    toolchain();
  const work = mkdtempSync(join(tmpdir(), "nomad-full-preview-"));
  const at = (file) => join(work, file);
  try {
    const classes = at("classes");
    const dex = at("dex");
    mkdirSync(classes);
    mkdirSync(dex);
    cpSync(join(source, "res"), at("res"), { recursive: true });
    let xml = readFileSync(join(source, "AndroidManifest.xml"), "utf8");
    if (!test) {
      xml = xml
        .replace("cn.nomadcity.v71preview.record", id + ".record")
        .replace("nomadcitypreview", "nomadcity105");
      const file = at("res/values/values.xml");
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace(
          "游城拓荒 · V71",
          "游城拓荒 · 增强版",
        ),
      );
    }
    if (!test && existsSync(icon)) {
      mkdirSync(at("res/mipmap-xxhdpi"));
      copyFileSync(icon, at("res/mipmap-xxhdpi/icon.png"));
      xml = xml.replace("@drawable/table", "@mipmap/icon");
    }
    if (!test && !existsSync(icon)) {
      for (const [name, bytes] of androidIcons(join(root, "apps/web/public"))) {
        const path = at("res/" + name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes);
      }
      xml = xml.replace("@drawable/table", "@mipmap/ic_launcher");
    }
    writeFileSync(at("AndroidManifest.xml"), xml);
    run(aapt, "compile", "--dir", at("res"), "-o", at("res.zip"));
    if (test) {
      mkdirSync(at("assets/www"), { recursive: true });
      for (const entry of entries)
        writeFileSync(
          at("assets/www/" + entry),
          '<meta charset="utf-8"><title>Full preview shell test</title>Shell test',
        );
    } else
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
      test ? version + "-test" : version,
      "--version-code",
      String(code),
      ...(test ? ["--debug-mode"] : ["--rename-manifest-package", id]),
      at("res.zip"),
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
      ...readdirSync(join(source, "java/cn/nomadcity/v71preview"))
        .filter((name) => name.endsWith(".java"))
        .map((name) => join(source, "java/cn/nomadcity/v71preview", name)),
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
        join(source, "test/TableTest.java"),
      );
      console.log(
        run(
          java,
          "-cp",
          [work, classes].join(delimiter),
          "cn.nomadcity.v71preview.TableTest",
        ).trim(),
      );
    }
    const pkg = join(classes, "cn/nomadcity/v71preview");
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
    const { key, pass } = test ? debugKey(keytool) : publisherKey();
    const apk = at("signed.apk");
    run(
      java,
      "-jar",
      signer,
      "sign",
      "--ks",
      key,
      "--ks-key-alias",
      test ? "preview" : "pioneer",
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
      !manifest.includes(
        "package: name='" + id + "' versionCode='" + code + "'",
      ) ||
      !manifest.includes(
        "versionName='" + (test ? version + "-test" : version) + "'",
      ) ||
      !manifest.includes(
        "launchable-activity: name='cn.nomadcity.v71preview.MainActivity'",
      ) ||
      manifest.includes("application-debuggable") !== !!test ||
      !verification.includes(
        test ? "CN=Nomad City Preview" : "CN=Nomad City Pioneer",
      )
    )
      throw Error("APK 包名、入口、调试标志或签名检查失败");
    const tree = run(
      aapt,
      "dump",
      "xmltree",
      "--file",
      "AndroidManifest.xml",
      apk,
    );
    for (const value of [
      id + ".record",
      test ? "nomadcitypreview" : "nomadcity105",
      "HostService",
    ]) {
      if (!tree.includes(value)) throw Error("APK 缺少 " + value);
    }
    const expected = [
      "VIBRATE",
      "INTERNET",
      "ACCESS_NETWORK_STATE",
      "ACCESS_WIFI_STATE",
      "CHANGE_WIFI_MULTICAST_STATE",
      "CAMERA",
      "FOREGROUND_SERVICE",
      "FOREGROUND_SERVICE_CONNECTED_DEVICE",
      "POST_NOTIFICATIONS",
      "WAKE_LOCK",
      "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
    ]
      .map((name) => "android.permission." + name)
      .sort();
    const actual = Array.from(
      run(aapt, "dump", "permissions", apk).matchAll(
        /uses-permission[^:]*: name='([^']+)'/g,
      ),
      (m) => m[1],
    ).sort();
    if (expected.join() !== actual.join())
      throw Error("APK 权限不符 " + actual.join());
    console.log("Verified permissions: " + actual.join(", "));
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
      "ZIP alignment, dex, provider, host service, deep link and local entry points verified.",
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
      basename(work).startsWith("nomad-full-preview-")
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
