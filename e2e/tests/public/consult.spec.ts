import { test, expect } from "@playwright/test";
import { TEST_PREFIX } from "../../helpers/supabase.helper";

test.describe("상담 신청 @p0", () => {
  test("비로그인 사용자가 상담을 신청할 수 있다", async ({ page }) => {
    // 실제로 상담을 저장하고 원장 알림톡·Meta Lead까지 보낸다 → 테스트용 DB에 연결한 서버에서만
    test.skip(process.env.E2E_WRITE !== "1", "E2E_WRITE=1 일 때만 실행 (테스트용 DB)");

    await page.goto("/consult", { waitUntil: "networkidle" });

    // [E2E] 접두사: global-teardown이 지운다
    await page.fill("#consult-name", `${TEST_PREFIX} 테스트`);
    await page.fill("#consult-phone", "01012345678");
    await page.selectOption("#consult-type", "admission");
    await page.fill("#consult-message", "E2E 테스트 문의입니다.");
    await page.click('button[type="submit"]');

    await expect(
      page.getByText("신청이 완료").first()
    ).toBeVisible({ timeout: 10000 });
  });

  test("필수 필드 미입력 시 제출이 차단된다", async ({ page }) => {
    await page.goto("/consult", { waitUntil: "networkidle" });

    await page.click('button[type="submit"]');

    // 주소만 보면 성공해도 통과하므로, 칸 아래 오류 문구로 확인한다
    await expect(page.getByText("이름은 2자 이상 입력해주세요")).toBeVisible();
    await expect(page.getByText("신청이 완료")).toHaveCount(0);
  });
});
