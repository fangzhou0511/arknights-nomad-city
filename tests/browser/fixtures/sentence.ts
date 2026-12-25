import type { Page } from "@playwright/test";

/** 把打开着的永续技能改成这句话；给的是选项上的字，没给的不动。 */
export async function sayThat(
  page: Page,
  said: { who?: string; did?: string; what?: string },
) {
  for (const [name, label] of [
    ["谁", said.who],
    ["做了什么", said.did],
    ["对什么", said.what],
  ] as const)
    if (label)
      await page.getByLabel(name, { exact: true }).selectOption({ label });
}
/** 在最后一个「＋ 加积木」里点一块；给的是它的名字。 */
export async function addBlock(page: Page, name: string) {
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page
    .locator(".mk-palette button")
    .filter({ has: page.locator("b", { hasText: name }) })
    .first()
    .click();
}
