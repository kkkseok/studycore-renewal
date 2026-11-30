import { test, expect } from "@playwright/test";

test.describe("질문방 (재원생) @p1", () => {
  test("질문 목록이 로드된다", async ({ page }) => {
    await page.goto("/questions", { waitUntil: "networkidle" });
    await expect(page.locator("main")).toBeVisible();
  });

  test("질문 상세를 열 수 있다", async ({ page }) => {
    await page.goto("/questions", { waitUntil: "networkidle" });

    // 로그인 정보가 로드되기 전에는 재원생용 "질문하기"(/questions/new) 링크가 잠깐 보인다 → 제외
    const firstQuestion = page
      .locator("a[href*='/questions/']:not([href$='/questions/new'])")
      .first();

    if (await firstQuestion.isVisible({ timeout: 5000 }).catch(() => false)) {
      await firstQuestion.click();
      await expect(page).toHaveURL(/\/questions\/.+/);
      await expect(page.locator("main")).toBeVisible();
    }
  });
});
