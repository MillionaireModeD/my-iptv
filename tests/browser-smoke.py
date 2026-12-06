"""Public, unauthenticated browser smoke tests. Never signs in or writes app data."""
import asyncio, os
from playwright.async_api import async_playwright
BASE = os.environ.get("APP", "http://127.0.0.1:8766/index.html")
async def check_engine(pw, name):
    browser = await getattr(pw, name).launch()
    page = await browser.new_page(viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    response = await page.goto(BASE, wait_until="networkidle", timeout=60000)
    assert response and response.ok, f"{name}: app page did not load"
    await page.wait_for_timeout(1500)
    assert await page.title() == "INTPROTO-TV"
    assert await page.locator("body").inner_text()
    assert await page.locator('script[type="module"][src*="app.js"]').count() == 1
    assert not await page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"), f"{name}: mobile overflow"
    manifest = await page.request.get(BASE.rsplit("/", 1)[0] + "/manifest.json")
    assert manifest.ok, f"{name}: manifest missing"
    await page.set_viewport_size({"width": 1365, "height": 900})
    assert not await page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"), f"{name}: desktop overflow"
    assert not errors, f"{name}: JavaScript errors: {errors}"
    print(f"PASS {name}: page, manifest, responsive layout, no uncaught JS errors")
    await browser.close()
async def main():
    async with async_playwright() as pw:
        for name in ("chromium", "firefox", "webkit"): await check_engine(pw, name)
if __name__ == "__main__": asyncio.run(main())
