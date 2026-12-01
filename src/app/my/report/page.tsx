"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Nav, Footer, Button } from "@/components/common";
import { ReportView } from "@/components/report/ReportView";
import { createClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import { getMyReport } from "@/domains/report/service";
import type { ReportViewData } from "@/domains/report/model";

/**
 * 재원생 본인의 월간 학습 리포트 (Phase 15 단계 3)
 * 로그인 필요(middleware: /my). 리포트는 원장이 계정을 연결한 뒤에 보인다(rpt_get_my_report).
 */
export default function MyReportPage() {
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "error" } | { kind: "none" } | { kind: "ok"; data: ReportViewData }
  >({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const data = await getMyReport(createClient());
      setState(data ? { kind: "ok", data } : { kind: "none" });
    } catch (e) {
      logger.exception(e, "my/report 리포트 조회 실패");
      setState({ kind: "error" });
    }
  }, []);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- 첫 진입 조회
  }, [load]);

  return (
    <>
      <Nav />
      <main className="page-body bg-stone">
        <section className="bg-navy section-sm px-6 md:px-13">
          <div className="mx-auto max-w-4xl">
            <Link
              href="/my"
              className="inline-flex items-center gap-1 text-secondary text-on-dark-muted hover:text-white transition-colors duration-200 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
              마이페이지
            </Link>
            <h1 className="mt-3 font-serif text-fluid-h2 font-bold leading-heading text-white">월간 학습 리포트</h1>
            <p className="mt-2 text-reading leading-prose text-on-dark-muted">
              독서실 입·퇴실 기록으로 계산한 순공부시간과 출석입니다.
            </p>
          </div>
        </section>

        <div className="mx-auto max-w-4xl px-6 py-8">
          {state.kind === "loading" && <p className="py-10 text-center text-body text-muted">불러오는 중…</p>}
          {state.kind === "error" && (
            <div className="border border-rule bg-white px-4 py-10 text-center">
              <p className="text-body text-ink">리포트를 불러오지 못했습니다.</p>
              <div className="mt-3">
                <Button size="sm" variant="ghost" onClick={() => void load()}>
                  다시 시도
                </Button>
              </div>
            </div>
          )}
          {state.kind === "none" && (
            <p className="border border-rule bg-white px-4 py-10 text-center text-body text-ink">
              아직 리포트가 연결되지 않았습니다.
              <br />
              <span className="text-muted">원장님이 계정을 연결하면 이곳에서 볼 수 있습니다.</span>
            </p>
          )}
          {state.kind === "ok" && <ReportView data={state.data} />}
        </div>
      </main>
      <Footer />
    </>
  );
}
