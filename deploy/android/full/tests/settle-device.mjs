// Run the same synthetic cases inside the MuMu preview WebView without loading or saving a room.
import { createRequire } from "node:module";
const { build } = createRequire(import.meta.resolve("vite"))("esbuild");
import { connect } from "./mumu.mjs";
import { withPhoneTree } from "../source-tree.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
const folder = process.env.UI_LOG;
const body = readFileSync(new URL("./settle.mjs", import.meta.url), "utf8");
let code = body
  .slice(
    body.indexOf("const clone = structuredClone;"),
    body.indexOf('writeFileSync(resolve(out, "actual.json"') > 0
      ? body.indexOf('writeFileSync(resolve(out, "actual.json"')
      : body.lastIndexOf("proof();") + 8,
  )
  .replace(
    /const\s*\{\s*RHINE_DEPARTMENTS\s*\}\s*=\s*await import\(root\s*\+\s*['"]original-labs.ts['"]\);/,
    "",
  );
code = code.slice(0, code.lastIndexOf("proof();") + 8);
await withPhoneTree(
  async (work) => {
    const src = `
 import * as E from './engine.ts';import * as D from './data.ts';import * as O from './oripathy-data.ts';
 import {FAN_MODULES} from './fan/registry.ts';import {RHINE_DEPARTMENTS} from './original-labs.ts';
 function assert(ok,msg){if(!ok)throw Error(msg||"assertion failed")}
 assert.equal=(x,y,m)=>assert(x===y,m||String(x)+' != '+String(y));
 const sort=(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:1)):v;
 assert.deepEqual=(x,y,m)=>assert(JSON.stringify(x,sort)===JSON.stringify(y,sort),m);
 ${code}
 globalThis.settlementResult=JSON.stringify({errors,records});
 `;
    const res = await build({
      stdin: { contents: src, resolveDir: join(work, "packages/rules/src") },
      target: "chrome101",
      bundle: true,
      write: false,
      plugins: [
        {
          name: "probe",
          setup(b) {
            b.onLoad({ filter: /[\\/]rules[\\/]src[\\/]engine\.ts$/ }, (a) => ({
              contents:
                readFileSync(a.path, "utf8").replace(
                  "execute(s, current);",
                  "globalThis.traceStep?.(current); execute(s, current);",
                ) +
                "\nexport {roleSteps,entrySteps,unlocked,enterpriseLevelText,advance};",
              loader: "ts",
            }));
          },
        },
      ],
    });
    const m = await connect();
    try {
      const result = JSON.parse(
        await m.js(
          "(()=>{const globalThis={};" +
            res.outputFiles[0].text +
            ";return globalThis.settlementResult})()",
        ),
      );
      const desktop = JSON.parse(
        readFileSync(join(folder, "actual.json"), "utf8"),
      );
      const diff = result.records
        .filter((x, i) => JSON.stringify(x) !== JSON.stringify(desktop[i]))
        .map((x) => x.key);
      const report = {
        userAgent: await m.js("navigator.userAgent"),
        total: result.records.length,
        errors: result.errors,
        diff,
        keys: result.records.map((x) => x.key),
      };
      writeFileSync(
        join(folder, "MuMu全表.json"),
        JSON.stringify(report, null, 2),
      );
      console.log(
        report.userAgent,
        report.total,
        report.errors.slice(0, 3),
        diff.slice(0, 3),
      );
      assert.equal(result.errors.length, 0);
      assert.deepEqual(result.records, desktop);
    } finally {
      m.close();
    }
  },
  { includePublic: false },
);
