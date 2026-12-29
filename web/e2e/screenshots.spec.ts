import { expect, test } from "@playwright/test";

/** For the README. `python e2e/run.py screenshots` writes it. */
test("a finished song", async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("textbox", { name: "Seed" }).fill("1");
  await page.getByRole("button", { name: "Make song" }).click();
  await expect(page.getByRole("link", { name: "Song WAV" })).toBeVisible({
    timeout: 360_000,
  });
  await expect(
    page.getByRole("group", { name: "Parts of the song" }),
  ).toBeVisible();
  await page.screenshot({ path: "../docs/screenshots/studio.png" });
});
