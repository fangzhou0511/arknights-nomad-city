import { describe, expect, it } from "vitest";
import { draftFile, readBrought } from "../apps/web/src/creator/draft-file.ts";
import { emptyPack } from "../apps/web/src/creator/model.ts";
import { mark, type DraftHistory } from "../apps/web/src/creator/versions.ts";

const image = "data:image/png;base64,AAAA";
const sound = "data:audio/wav;base64,AAAA";
function history(): DraftHistory {
  return {
    versions: [
      {
        name: "自动记的",
        at: 1200,
        auto: true,
        tests: [],
        pack: {
          ...emptyPack("初稿"),
          images: { icon: mark(image) },
          sounds: { 选中: mark(sound) },
        },
      },
    ],
    media: { [mark(image)]: image, [mark(sound)]: sound },
  };
}

describe("带版本的创作台备份", () => {
  it("区分当前稿与历史稿，过期的本机编号不会导入", () => {
    const saved = history();
    const row = { pack: emptyPack("改完"), history: saved };
    const out = JSON.parse(draftFile([row]));
    out.drafts[0].history.versions[0].draft = "本机编号";
    const got = readBrought(JSON.stringify(out));
    expect(got.wrong).toEqual([]);
    expect(got.packs[0].pack).toEqual(row.pack);
    expect(got.packs[0].history).toEqual(saved);
  });

  it.each([
    [
      "缺少媒体",
      (h: DraftHistory) => {
        delete h.media[mark(sound)];
      },
    ],
    [
      "媒体内容变了",
      (h: DraftHistory) => {
        h.media[mark(image)] = sound;
      },
    ],
    [
      "时间重复",
      (h: DraftHistory) => {
        h.versions.push(h.versions[0]);
      },
    ],
    [
      "超过版本上限",
      (h: DraftHistory) => {
        h.versions = Array.from({ length: 26 }, (_, i) => ({
          ...h.versions[0],
          at: i + 1,
        }));
      },
    ],
    [
      "测试损坏",
      (h: DraftHistory) => {
        Object.assign(h.versions[0], { tests: [{}] });
      },
    ],
    [
      "外部地址",
      (h: DraftHistory) => {
        const url = "https://example.com/a.png";
        h.media[mark(url)] = url;
        h.versions[0].pack.images.icon = mark(url);
      },
    ],
  ] as const)("历史出现%s，明确提示并保留当前稿和别的草稿", (_, damage) => {
    const broken = history();
    damage(broken);
    const got = readBrought(
      draftFile([
        { pack: emptyPack("甲"), history: broken },
        { pack: emptyPack("乙"), history: history() },
      ]),
    );
    expect(got.packs).toHaveLength(2);
    expect(got.packs[0].history).toBeUndefined();
    expect(got.packs[1].history).toEqual(history());
    expect(got.wrong).toEqual([expect.stringMatching(/甲.*历史版本未恢复/)]);
  });
});
