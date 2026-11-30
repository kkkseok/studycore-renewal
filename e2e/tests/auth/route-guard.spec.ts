import { test, expect } from "@playwright/test";

test.describe("라우트 보호 @p0", () => {
  test("비로그인 사용자도 /notices에 접근할 수 있다 (공개 공지)", async ({
    page,
  }) => {
    await page.goto("/notices");
    await expect(page).toHaveURL(/\/notices/, { timeout: 10000 });
  });

  test("비로그인 사용자가 /questions 접근 시 /login으로 리다이렉트", async ({
    page,
  }) => {
    await page.goto("/questions");
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
  });

  test("도시락은 숨김 기능이라 /meal 접근 시 홈으로 리다이렉트", async ({
    page,
  }) => {
    await page.goto("/meal");
    await expect(page).toHaveURL(/localhost:\d+\/$/, { timeout: 10000 });
  });

  test("비로그인 사용자가 /my 접근 시 /login으로 리다이렉트", async ({
    page,
  }) => {
    await page.goto("/my");
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
  });

  test("비로그인 사용자가 /admin 접근 시 /login으로 리다이렉트", async ({
    page,
  }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
  });

  test("비로그인 사용자도 /manual에 접근할 수 있다 (공개 매뉴얼)", async ({
    page,
  }) => {
    await page.goto("/manual");
    await expect(page).toHaveURL(/\/manual/, { timeout: 10000 });
  });

  test("리다이렉트 URL에 원래 경로가 포함된다", async ({ page }) => {
    await page.goto("/questions");
    await expect(page).toHaveURL(/\/login\?redirect=%2Fquestions/, {
      timeout: 10000,
    });
  });
});
