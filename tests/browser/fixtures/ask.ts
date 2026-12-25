import type { Page } from "@playwright/test";

/** Says yes to every question of the game that comes up in this test. */
export const agree = (page: Page) =>
  page.addLocatorHandler(page.locator("dialog.ask"), (asked) =>
    asked.locator(".ask-yes").click(),
  );
