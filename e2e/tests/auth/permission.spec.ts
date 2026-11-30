import { test as base, expect } from "@playwright/test";
import path from "path";
import fs from "fs";

const AUTH_DIR = path.join(__dirname, "../../.auth");
const adminAuthPath = `${AUTH_DIR}/admin.json`;
const assistantAuthPath = `${AUTH_DIR}/assistant.json`;

base.describe("역할별 접근 제어 @p1", () => {
  base.describe.configure({ retries: 0 });

  base.describe("스태프 → 재원생 전용 라우트 차단", () => {
    base.skip(
      () => !fs.existsSync(adminAuthPath),
      "admin 세션 파일 없음"
    );
    base.use({ storageState: adminAuthPath });

    base("admin이 /admin/meal 접근 시 /admin으로 리다이렉트 (숨김 기능)", async ({
      page,
    }) => {
      await page.goto("/admin/meal");
      await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });
    });

    base("admin이 /questions/new 접근 시 /admin으로 리다이렉트", async ({
      page,
    }) => {
      await page.goto("/questions/new");
      await expect(page).toHaveURL(/\/admin/, { timeout: 10000 });
    });

    base("admin이 /reviews/write 접근 시 /admin으로 리다이렉트", async ({
      page,
    }) => {
      await page.goto("/reviews/write");
      await expect(page).toHaveURL(/\/admin/, { timeout: 10000 });
    });
  });

  base.describe("assistant 접근 제한", () => {
    base.skip(
      () => !fs.existsSync(assistantAuthPath),
      "assistant 세션 파일 없음"
    );
    base.use({ storageState: assistantAuthPath });

    base("assistant가 /admin/guide 접근 가능", async ({ page }) => {
      await page.goto("/admin/guide");
      await expect(page).toHaveURL(/\/admin\/guide/, { timeout: 10000 });
    });

    base("assistant가 /admin/consultations에서 조회·접수만 가능", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/admin/consultations", { waitUntil: "networkidle" });
      await expect(page).toHaveURL(/\/admin\/consultations/, { timeout: 10000 });
      await expect(page.getByRole("button", { name: "문의 추가" })).toBeVisible();
      // 사이드바: 조교는 상담·질문·매뉴얼만
      await expect(page.getByRole("link", { name: "회원", exact: true })).toHaveCount(0);

      await page.getByRole("tab", { name: /전체/ }).click();
      await expect(page.getByText("불러오는 중...")).toHaveCount(0, { timeout: 10000 });
      if ((await page.getByText("상담 문의가 없습니다.").count()) === 0) {
        await page.locator("tbody tr").first().click();
        const panel = page.getByRole("complementary", { name: /상담 상세/ });
        await expect(panel).toBeVisible();
        // 기록은 가능, 종료·삭제·판정은 원장만
        await expect(panel.getByRole("button", { name: /기록/ })).toBeVisible();
        await expect(panel.getByText("종료 처리는 원장님이 합니다.")).toBeVisible();
        await expect(panel.getByText("이 문의 삭제")).toHaveCount(0);
        await expect(panel.getByLabel("대상 리드 판정")).toBeDisabled();
      }
    });

    base("assistant는 홈 내비게이션에서 상담 화면으로 갈 수 있다", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/", { waitUntil: "networkidle" });
      const link = page.getByRole("navigation").getByRole("link", { name: "상담", exact: true });
      await expect(link.first()).toHaveAttribute("href", "/admin/consultations", {
        timeout: 10000,
      });
      // 관리자 메뉴는 원장만
      await expect(
        page.getByRole("navigation").getByRole("link", { name: "관리자", exact: true })
      ).toHaveCount(0);
    });

    base("assistant가 /admin/members 접근 시 홈으로 리다이렉트", async ({
      page,
    }) => {
      await page.goto("/admin/members");
      await expect(page).toHaveURL("/", { timeout: 10000 });
    });
  });
});
