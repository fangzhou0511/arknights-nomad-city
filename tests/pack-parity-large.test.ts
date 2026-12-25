import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { packTrouble } from "../packages/rules/src/mods/compile.ts";
import { compareWithCode, same } from "./fixtures/pack-parity.ts";

const trouble: string[] = [];
const note = (where: string, text: string) =>
  void trouble.push(`${where}：${text}`);
beforeAll(() => void packTrouble.add(note));
afterAll(() => void packTrouble.delete(note));

describe("用积木重做的同人卡和代码版逐步一致", () => {
  it.each([[[0]], [[1]]])(
    "巴别塔 %j",
    async (seeds) => {
      expect(await compareWithCode(["company-babel"], { seeds })).toEqual(
        same(seeds),
      );
      expect(trouble).toEqual([]);
    },
    60000,
  );
  it.each([
    ["emma", /fan-emma|艾玛|专属|珠璧|产业集群|源石科技|联盟革新/],
    ["mizuki", /fan-mizuki|水月|深蓝|犹疑|观望|决心|光辉|湛蓝|指令卡/],
  ])(
    "企业家 %s",
    async (name, wish) => {
      const seeds = [2, 3];
      expect(
        await compareWithCode(["entrepreneur-" + name], {
          seeds,
          wish,
          expert: true,
        }),
      ).toEqual(same(seeds));
      expect(trouble).toEqual([]);
    },
    60000,
  );
});
