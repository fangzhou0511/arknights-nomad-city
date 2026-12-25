import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { packTrouble } from "../packages/rules/src/mods/compile.ts";
import { compareWithCode, same } from "./fixtures/pack-parity.ts";

const trouble: string[] = [];
const note = (where: string, text: string) =>
  void trouble.push(`${where}：${text}`);
beforeAll(() => void packTrouble.add(note));
afterAll(() => void packTrouble.delete(note));

describe("用积木重做的同人卡和代码版逐步一致", () => {
  const wishes = {
    "caster-agent": /fan-caster|灰礼帽|情报|邦德|老总|乞丐/,
    ivan: /fan-ivan|启示|箴言|尊严|光明|言语|价值/,
  };
  it.each([
    ["caster-agent", 2],
    ["caster-agent", 3],
    ["ivan", 1],
    ["ivan", 2],
    ["ivan", 3],
  ] as const)(
    "企业家 %s，第 %i 局",
    async (name, seed) => {
      const seeds = [seed];
      const wish = wishes[name];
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
