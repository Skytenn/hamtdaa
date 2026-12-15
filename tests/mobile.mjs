import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
try {
  for (const width of [320, 390, 768, 1280]) {
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      permissions: ["geolocation"],
      geolocation: { latitude: 47.9188, longitude: 106.9176, accuracy: 10 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:3198", { waitUntil: "domcontentloaded" });
    await page.locator("html[data-theme]").waitFor({ state: "attached" });
    const post = async () => {
      await page.locator(".location-dot").waitFor();
      await page.locator(".near-dock .primary").click();
    };
    await post();
    const check = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await check();
    const wait = page.getByLabel("Хугацаа");
    assert.equal(await wait.inputValue(), "15");
    await wait.selectOption("10");
    await page.reload({ waitUntil: "domcontentloaded" });
    await post();
    await page.waitForFunction(
      () =>
        document.querySelector('select[aria-label="Хугацаа"]')?.value === "10",
    );
    assert.equal(await wait.inputValue(), "10");
    await page
      .locator(".switch")
      .getByRole("button", { name: "Жолооч", exact: true })
      .click();
    await page.getByLabel("Сул суудал").waitFor();
    const departure = page.getByLabel("Хугацаа");
    assert.equal(await departure.inputValue(), "10");
    await departure.selectOption("30");
    assert.equal(await departure.inputValue(), "30");
    await check();
    await page.getByText("Профайл").click();
    await page.getByText("Бараан").click();
    await check();
    await page.getByText("Нэвтрэх").click();
    await page.getByText("Код авах").waitFor();
    await check();
    assert.deepEqual(errors, []);
    console.log(width, "ok");
    await page.close();
  }
} finally {
  await browser.close();
}
