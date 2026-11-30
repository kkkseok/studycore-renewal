import { test, expect } from "@playwright/test";

// 읽기 전용 확인만 한다 (운영 데이터에 기록·종료·삭제를 남기지 않는다)
const SHOT_DIR = process.env.E2E_SHOT_DIR;

test.describe("어드민 상담 @p0", () => {
  test("탭·목록·상세 패널이 표시된다", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/consultations", { waitUntil: "networkidle" });

    await expect(page.getByRole("button", { name: "문의 추가" })).toBeVisible();
    for (const name of ["할 일", "진행 중", "종료", "전체"]) {
      await expect(page.getByRole("tab", { name: new RegExp(name) })).toBeVisible();
    }

    await page.getByRole("tab", { name: /전체/ }).click();
    const firstRow = page.locator("tbody tr").first();
    await expect(firstRow).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("불러오는 중...")).toHaveCount(0, { timeout: 10000 });
    if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/consult-list.png` });

    // 문의가 하나라도 있으면 상세 패널을 연다
    if ((await page.getByText("상담 문의가 없습니다.").count()) === 0) {
      await firstRow.click();
      const panel = page.getByRole("complementary", { name: /상담 상세/ });
      await expect(panel).toBeVisible();
      await expect(panel.getByText("상담 기록", { exact: true })).toBeVisible();
      await expect(panel.getByLabel("대상 리드 판정")).toBeVisible();
      await expect(panel.getByText("불러오는 중...")).toHaveCount(0, { timeout: 10000 });
      if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/consult-detail.png`, fullPage: true });
    }
  });

  test("문의 추가 모달이 열리고 필수값을 검증한다", async ({ page }) => {
    await page.goto("/admin/consultations", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "문의 추가" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "문의 추가" })).toBeVisible();
    await dialog.getByRole("button", { name: "등록" }).click();
    await expect(dialog.getByText("올바른 전화번호 형식을 입력해주세요")).toBeVisible();
    await expect(dialog.getByText("문의 내용을 한 줄 이상 적어주세요")).toBeVisible();
    if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/consult-intake.png` });

    await dialog.getByRole("button", { name: "취소" }).click();
    await expect(dialog).toHaveCount(0);
  });

  test("검색은 전체에서 찾고, 지우면 보던 탭으로 돌아간다", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/consultations", { waitUntil: "networkidle" });
    const todo = page.getByRole("tab", { name: /할 일/ });
    const all = page.getByRole("tab", { name: /전체/ });
    await expect(todo).toHaveAttribute("aria-selected", "true");

    const search = page.getByPlaceholder("이름 또는 연락처");
    await search.fill("없는이름zzz");
    await expect(all).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("검색 결과가 없습니다.")).toBeVisible({ timeout: 10000 });

    await search.fill("");
    await expect(todo).toHaveAttribute("aria-selected", "true");
  });
});
