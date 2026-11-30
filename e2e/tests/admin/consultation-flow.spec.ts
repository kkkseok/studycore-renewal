import fs from "fs";
import path from "path";

import { test, expect, type Page } from "@playwright/test";

/**
 * 상담 쓰기 흐름: 문의 추가 → 메모 → 통화 기록 + 다음 조치 → 조치일만 변경 → 종료 → 종료 취소 → 삭제
 *
 * 실제 데이터를 만들고 지우므로 운영 DB에 연결된 서버에서는 돌리지 않는다.
 * 테스트용 DB에 연결한 서버에서 E2E_WRITE=1 로만 실행한다.
 */
const SHOT_DIR = process.env.E2E_SHOT_DIR;
const NAME = `[E2E] 상담${Date.now().toString().slice(-5)}`;
// 010-0000-xxxx: 실제로 쓰이지 않는 번호대
const PHONE_TAIL = String(1000 + Math.floor(Math.random() * 9000));
const PHONE = `010-0000-${PHONE_TAIL}`;
const PHONE_2 = `010-0001-${PHONE_TAIL}`;
const PHONE_3 = `010-0002-${PHONE_TAIL}`;
const PHONE_FIXED = `010-0003-${PHONE_TAIL}`;
const assistantAuthPath = path.join(__dirname, "../../.auth/assistant.json");

/** 문의 추가 모달을 채우고 등록한다 (등록 후 상세 패널이 열린다) */
async function addInquiry(
  page: Page,
  input: { phone: string; name: string; summary: string; linkExisting?: boolean }
) {
  await page.getByRole("button", { name: "문의 추가" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("연락처 *", { exact: true }).fill(input.phone);
  await dialog.getByLabel(/학생 이름/).fill(input.name);
  await dialog.getByLabel("문의 내용 *", { exact: true }).fill(input.summary);
  if (input.linkExisting) {
    await expect(dialog.getByText("같은 번호의 기록이 있습니다.")).toBeVisible();
    await dialog.getByRole("checkbox").first().check();
  }
  await dialog.getByRole("button", { name: "등록" }).click();
  await expect(dialog).toHaveCount(0);
}

function kstDateTimeLocal(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace(" ", "T");
}

async function shot(page: Page, name: string) {
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
}

test.describe("어드민 상담 쓰기 흐름 @write", () => {
  test.skip(process.env.E2E_WRITE !== "1", "E2E_WRITE=1 일 때만 실행 (테스트용 DB)");

  test("접수부터 종료·삭제까지", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/admin/consultations", { waitUntil: "networkidle" });

    // 1) 문의 추가
    await page.getByRole("button", { name: "문의 추가" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("연락처 *", { exact: true }).fill(PHONE);
    await dialog.getByLabel("누구 번호인가요").selectOption("parent");
    await expect(dialog.getByText("학생 연락처 (선택)")).toBeVisible();
    await dialog.getByLabel(/학생 이름/).fill(NAME);
    await dialog.getByLabel("학년").fill("고1");
    await dialog.getByLabel("관심 프로그램").selectOption("winter");
    // 프로그램을 고르면 시즌 연도가 채워진다
    await expect(dialog.getByLabel("시즌 연도")).toHaveValue(/^20\d{2}$/);
    await dialog.getByLabel(/유입/).selectOption("referral");
    await dialog.getByLabel("문의 내용 *", { exact: true }).fill("윈터스쿨 비용 문의. 저녁 통화 가능.");
    await shot(page, "flow-1-intake");
    await dialog.getByRole("button", { name: "등록" }).click();
    await expect(dialog).toHaveCount(0);

    // 2) 등록 직후 상세 패널이 열리고 신규 상태
    const panel = page.getByRole("complementary", { name: /상담 상세/ });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { name: NAME })).toBeVisible();
    await expect(panel.getByText("신규", { exact: true })).toBeVisible();
    await expect(panel.getByText("전화 접수")).toBeVisible();
    await expect(panel.getByText("학부모", { exact: true }).first()).toBeVisible();

    // 할 일 탭에 보인다
    await page.getByRole("tab", { name: /할 일/ }).click();
    const row = page.locator("tbody tr", { hasText: NAME });
    await expect(row).toBeVisible();
    await expect(row.getByText("첫 연락 필요")).toBeVisible();
    await shot(page, "flow-2-created");

    // 3) 메모만 남기면 신규로 남는다
    await panel.getByRole("radio", { name: "메모" }).click();
    await panel.getByPlaceholder(/상담 내용을 적어 주세요/).fill("조교가 전화 받음. 원장님 회신 필요.");
    await panel.getByRole("button", { name: /기록.*저장/ }).click();
    await expect(page.getByText("기록을 저장했습니다.")).toBeVisible();
    await expect(panel.getByText("조교가 전화 받음. 원장님 회신 필요.")).toBeVisible();
    await expect(panel.getByText("신규", { exact: true })).toBeVisible();

    // 4) 통화 기록(이틀 전) + 다음 조치 "내일" → 연락함
    await panel.getByRole("radio", { name: "전화" }).click();
    await panel.getByPlaceholder(/상담 내용을 적어 주세요/).fill("비용 안내. 아이와 상의 후 연락 주기로 함.");
    await panel.getByLabel("상담 일시").fill(kstDateTimeLocal(-2));
    await panel.getByRole("button", { name: "내일", exact: true }).click();
    await panel.getByPlaceholder(/다음에 할 일/).fill("결정 여부 확인 전화");
    await panel.getByRole("button", { name: "기록 + 다음 조치 저장" }).click();
    await expect(panel.getByText("비용 안내. 아이와 상의 후 연락 주기로 함.")).toBeVisible();
    await expect(panel.getByText("연락함", { exact: true })).toBeVisible();
    // 다음 조치가 내일이므로 할 일에서 빠진다
    await expect(row).toHaveCount(0);
    await page.getByRole("tab", { name: /진행 중/ }).click();
    await expect(row).toBeVisible();
    await expect(row.getByText("연락 후 2일")).toBeVisible();
    await shot(page, "flow-3-logged");

    // 5) 조치일만 바꾸기
    await expect(panel.getByRole("button", { name: "조치일만 저장" })).toHaveCount(0);
    await panel.getByRole("button", { name: "1주 뒤", exact: true }).click();
    await panel.getByRole("button", { name: "조치일만 저장" }).click();
    await expect(page.getByText("다음 조치일을 저장했습니다.")).toBeVisible();
    await expect(panel.getByRole("button", { name: "조치일만 저장" })).toHaveCount(0);

    // 6) 분류: 대상 판정, 주 연락처 정정 칸이 보인다
    await panel.getByLabel("대상 리드 판정").selectOption("target");
    await expect(panel.getByLabel("대상 리드 판정")).toHaveValue("target");
    await expect(panel.getByLabel("주 연락처", { exact: true })).toHaveValue(PHONE);

    // 7) 미등록 종료: 사유를 골라야 종료 버튼이 켜진다
    await panel.getByRole("radio", { name: "미등록" }).click();
    const closeButton = panel.getByRole("button", { name: "미등록(으)로 종료" });
    await expect(closeButton).toBeDisabled();
    await panel.getByLabel("미등록 사유").selectOption("cost");
    await closeButton.click();
    await expect(page.getByText("상담을 종료했습니다.")).toBeVisible();
    await expect(panel.getByText(/개인정보 삭제 예정일/)).toBeVisible();
    await expect(panel.getByText(/미등록 · 비용/)).toBeVisible();
    await page.getByRole("tab", { name: /종료/ }).click();
    await expect(row).toBeVisible();
    await shot(page, "flow-4-closed");

    // 8) 종료 취소 → 다시 연락함
    await panel.getByRole("button", { name: "종료 취소" }).click();
    await expect(page.getByText("종료를 취소했습니다.")).toBeVisible();
    await expect(panel.getByText("연락함", { exact: true })).toBeVisible();
    // 대상 판정은 그대로
    await expect(panel.getByLabel("대상 리드 판정")).toHaveValue("target");

    // 9) 삭제
    await panel.getByText("이 문의 삭제").click();
    await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
    await expect(page.getByText("삭제되었습니다.")).toBeVisible();
    await expect(panel).toHaveCount(0);
    await page.getByRole("tab", { name: /전체/ }).click();
    await expect(page.locator("tbody tr", { hasText: NAME })).toHaveCount(0);
  });

  test("등록했던 학생의 재문의 연결, 주 연락처 정정", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/admin/consultations", { waitUntil: "networkidle" });
    const panel = page.getByRole("complementary", { name: /상담 상세/ });
    const first = `${NAME}-가`;
    const second = `${NAME}-나`;

    // 첫 문의를 등록으로 종료
    await addInquiry(page, { phone: PHONE_2, name: first, summary: "썸머스쿨 문의" });
    await expect(panel.getByRole("heading", { name: first })).toBeVisible();
    await panel.getByRole("radio", { name: "등록", exact: true }).click();
    await panel.getByRole("button", { name: "등록(으)로 종료" }).click();
    await expect(page.getByText("상담을 종료했습니다.")).toBeVisible();

    // 같은 번호로 다시 문의 → 모달에서 바로 연결하면 유입이 "기존 재원·재등록"으로 채워진다
    await addInquiry(page, {
      phone: PHONE_2,
      name: second,
      summary: "윈터스쿨도 다니고 싶다고 함",
      linkExisting: true,
    });
    await expect(panel.getByRole("heading", { name: second })).toBeVisible();
    await expect(panel.getByLabel(/^유입/)).toHaveValue("returning");
    await expect(panel.getByText("같은 학생", { exact: true })).toBeVisible();
    await shot(page, "flow-5-returning");

    // 잘못 묶었을 때: 이 문의만 묶음에서 뺐다가 다시 연결
    await panel.getByRole("button", { name: "해제", exact: true }).click();
    await expect(page.getByText("같은 학생 연결을 해제했습니다.")).toBeVisible();
    await expect(panel.getByText("같은 학생", { exact: true })).toHaveCount(0);
    await panel.getByRole("button", { name: "같은 학생으로 연결" }).click();
    await expect(panel.getByText("같은 학생", { exact: true })).toBeVisible();

    // 미래 상담 일시는 저장 전에 막는다
    await panel.getByPlaceholder(/상담 내용을 적어 주세요/).fill("미래 일시 검증");
    await panel.getByLabel("상담 일시").fill(kstDateTimeLocal(2));
    await panel.getByRole("button", { name: "기록 + 다음 조치 저장" }).click();
    await expect(panel.getByText("상담 일시는 지금보다 뒤일 수 없습니다")).toBeVisible();
    await panel.getByPlaceholder(/상담 내용을 적어 주세요/).fill("");

    // 주 연락처 정정: 잘못된 값은 되돌리고, 올바른 값은 저장
    const phoneInput = panel.getByLabel("주 연락처", { exact: true });
    await phoneInput.fill("010-12");
    await phoneInput.blur();
    await expect(page.getByText("주 연락처를 확인해주세요.")).toBeVisible();
    await expect(phoneInput).toHaveValue(PHONE_2);
    await phoneInput.fill(PHONE_FIXED);
    await phoneInput.blur();
    await expect(panel.getByRole("link", { name: PHONE_FIXED })).toBeVisible();

    // 정리
    for (const name of [second, first]) {
      await page.getByRole("tab", { name: /전체/ }).click();
      await page.locator("tbody tr", { hasText: name }).click();
      await expect(panel.getByRole("heading", { name })).toBeVisible();
      await panel.getByText("이 문의 삭제").click();
      await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
      await expect(panel).toHaveCount(0);
    }
  });
});

test.describe("조교 상담 쓰기 흐름 @write", () => {
  test.skip(process.env.E2E_WRITE !== "1", "E2E_WRITE=1 일 때만 실행 (테스트용 DB)");
  test.skip(() => !fs.existsSync(assistantAuthPath), "assistant 세션 파일 없음");
  test.use({ storageState: assistantAuthPath });

  test("접수·기록·조치일 변경은 되고, 분류·종료·삭제는 안 된다", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/admin/consultations", { waitUntil: "networkidle" });
    const panel = page.getByRole("complementary", { name: /상담 상세/ });
    const name = `${NAME}-조교`;

    await addInquiry(page, { phone: PHONE_3, name, summary: "방문 상담 가능한 시간 문의" });
    await expect(panel.getByRole("heading", { name })).toBeVisible();

    // 기록 + 다음 조치
    await panel.getByPlaceholder(/상담 내용을 적어 주세요/).fill("토요일 오후 방문 희망.");
    await panel.getByRole("button", { name: "3일 뒤", exact: true }).click();
    await panel.getByRole("button", { name: "기록 + 다음 조치 저장" }).click();
    await expect(page.getByText("기록을 저장했습니다.")).toBeVisible();
    await expect(panel.getByText("토요일 오후 방문 희망.")).toBeVisible();
    await expect(panel.getByText("연락함", { exact: true })).toBeVisible();

    // 조치일만 바꾸기
    await panel.getByRole("button", { name: "1주 뒤", exact: true }).click();
    await panel.getByRole("button", { name: "조치일만 저장" }).click();
    await expect(page.getByText("다음 조치일을 저장했습니다.")).toBeVisible();

    // 분류·연락처는 읽기 전용, 종료·삭제는 없음
    await expect(panel.getByLabel("주 연락처", { exact: true })).toBeDisabled();
    await expect(panel.getByLabel("문의일")).toBeDisabled();
    await expect(panel.getByLabel(/^유입/)).toBeDisabled();
    await expect(panel.getByLabel("대상 리드 판정")).toBeDisabled();
    await expect(panel.getByText("종료 처리는 원장님이 합니다.")).toBeVisible();
    await expect(panel.getByText("이 문의 삭제")).toHaveCount(0);
    await shot(page, "flow-6-assistant");
    // 조교는 삭제 권한이 없다 — 남은 [E2E] 문의는 global-teardown이 지운다
  });
});
