import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { packTrouble } from "../packages/rules/src/mods/compile.ts";
import { compareWithCode, same } from "./fixtures/pack-parity.ts";

const trouble: string[] = [];
const note = (where: string, text: string) =>
  void trouble.push(`${where}：${text}`);
beforeAll(() => void packTrouble.add(note));
afterAll(() => void packTrouble.delete(note));

describe("用积木重做的同人卡和代码版逐步一致", () => {
  const small = Object.keys(EXAMPLES).filter(
    (id) => !EXAMPLES[id].expert && !EXAMPLES[id].company,
  );
  it.each([[[0]], [[1]], [[2]], [[3]]])(
    "角色、设施和城市样式 %j",
    async (seeds) => {
      expect(small).toHaveLength(23);
      expect(await compareWithCode(small, { seeds })).toEqual(same(seeds));
      expect(trouble).toEqual([]);
    },
    60000,
  );
});
