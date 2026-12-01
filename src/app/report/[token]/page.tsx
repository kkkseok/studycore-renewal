import type { Metadata } from "next";
import { Nav, Footer } from "@/components/common";
import { ReportView } from "@/components/report/ReportView";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";
import { getReportByToken } from "@/domains/report/service";

/**
 * 학부모·학생 개인 링크 리포트 (Phase 15 단계 4). 로그인 없음.
 * 링크 확인은 서버에서 service_role로 한다 — 로그인한 사람이 열어도 그 사람 권한이 섞이지 않게 쿠키 없는 클라이언트.
 * 없음·폐기·만료 링크는 같은 안내(어느 쪽인지 드러내지 않음). 검색 제외·리퍼러 없음은 next.config.js 헤더와 아래 metadata.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "월간 학습 리포트",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function kstDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" })
    .formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("month")}월 ${get("day")}일`;
}

export default async function ReportLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let result: Awaited<ReturnType<typeof getReportByToken>> = null;
  let failed = false;
  try {
    result = await getReportByToken(createServiceRoleClient(), token);
  } catch (e) {
    logger.exception(e, "report/[token] 리포트 조회 실패");
    failed = true;
  }

  return (
    <>
      <Nav />
      <main className="page-body bg-stone">
        <section className="bg-navy section-sm px-6 md:px-13">
          <div className="mx-auto max-w-4xl">
            <h1 className="font-serif text-fluid-h2 font-bold leading-heading text-white">월간 학습 리포트</h1>
            <p className="mt-2 text-reading leading-prose text-on-dark-muted">
              독서실 입·퇴실 기록으로 계산한 순공부시간과 출석입니다.
            </p>
          </div>
        </section>

        <div className="mx-auto max-w-4xl px-6 py-8">
          {result ? (
            <>
              <ReportView data={result.data} initialMonth={result.month} />
              <p className="mt-6 text-caption leading-prose text-muted">
                이 링크는 {kstDate(result.expiresAt)}까지 열립니다. 학생 본인과 보호자께만 보내드린 링크이니 다른
                사람에게 전달하지 말아 주세요.
              </p>
            </>
          ) : (
            <div className="border border-rule bg-white px-4 py-10 text-center">
              <p className="text-body text-ink">
                {failed ? "리포트를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요." : "열 수 없는 링크입니다."}
              </p>
              {!failed && (
                <p className="mt-2 text-body text-muted">
                  기간이 지났거나 주소가 올바르지 않습니다. 최근에 받은 알림톡의 링크로 열어 주세요.
                </p>
              )}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
