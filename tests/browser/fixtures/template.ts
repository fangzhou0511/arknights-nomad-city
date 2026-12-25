import type { Page } from "@playwright/test";

/** Opens 「选择模板」 on the open card and takes the one with this name. */
export async function takeTemplate(page: Page, name: string) {
  await page.getByRole("button", { name: "选择模板" }).first().click();
  const window = page.getByRole("dialog", { name: "选择模板" });
  await window
    .getByRole("button", { name: new RegExp(`^模板：${name}`) })
    .click();
  await window.getByRole("button", { name: "用这个模板" }).click();
}
