import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
try {
  for (const [width, height] of [
    [320, 568],
    [375, 812],
    [390, 844],
    [430, 932],
    [768, 1024],
    [1440, 900],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      permissions: ["geolocation"],
      geolocation: { latitude: 47.9188, longitude: 106.9176, accuracy: 10 },
      colorScheme: width === 430 ? "dark" : "light",
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.name));
    await p.goto("http://127.0.0.1:3198");
    await p.locator(".location-dot").waitFor();
    await p.locator(".gm-style-cc").first().waitFor({ state: "attached" });
    await p.waitForTimeout(800);
    const check = async () =>
      assert.ok(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.documentElement.scrollHeight <= innerHeight,
        ),
      );
    await check();
    await p.screenshot({ path: "review/nearby-" + width + ".png" });
    for (const f of await p.locator(".near-filters button").all()) {
      await f.click();
      assert.equal(await f.getAttribute("aria-pressed"), "true");
    }
    await p.locator(".near-dock .primary").click();
    await p.getByLabel("Очих газар").waitFor();
    await check();
    await p.waitForTimeout(600);
    await p.screenshot({ path: "review/post-" + width + ".png" });
    await p.getByRole("button", { name: "Хаах", exact: true }).click();
    assert.deepEqual(errors, []);
    console.log(width, "ok");
    await p.close();
  }
  const p = await browser.newPage({
    permissions: [],
    viewport: { width: 375, height: 812 },
  });
  await p.goto("http://127.0.0.1:3198");
  await p.locator(".area-control").click();
  await p.getByRole("textbox", { name: "Миний байршил" }).fill("Зайсан толгой");
  await p.locator(".options button").first().click();
  await p.locator(".area-control").waitFor();
  assert.match(await p.locator(".area-control").innerText(), /Зайсан/i);
  console.log("manual location passed");
} finally {
  await browser.close();
}
