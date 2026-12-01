"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/common/Button";
import { ReportView } from "@/components/report/ReportView";
import { createBrowserClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import { getMemberReport } from "@/domains/report/service";
import type { ReportViewData } from "@/domains/report/model";

/**
 * 상담 화면 (2026-12-01): 원장이 PC 화면을 학생에게 보여 주며 상담할 때 쓴다.
 * 사이드바·상단 바·회원 정보·관리 버튼을 가리고 리포트만 화면 가득 보여 준다(어드민 레이아웃 위에 덮음).
 * "보정하러 가기"는 원장만 쓰는 링크지만 학생이 봐도 문제없는 문구라 둔다.
 */
export default function CounselReportPage() {
  const { id } = useParams<{ id: string }>();
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "error" } | { kind: "none" } | { kind: "ok"; data: ReportViewData }
  >({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const data = await getMemberReport(createBrowserClient(), id);
      setState(data ? { kind: "ok", data } : { kind: "none" });
    } catch (e) {
      logger.exception(e, "상담 화면 리포트 조회 실패");
      setState({ kind: "error" });
    }
  }, [id]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- 첫 진입 조회
  }, [load]);

  return (
    // 사이드바(z-50)·상단 바(z-30) 위. 일자 모달(BaseModal)은 이 안에 그려지므로 함께 보인다
    <div className="fixed inset-0 z-[55] overflow-y-auto bg-stone">
      <div className="sticky top-0 z-10 border-b border-rule bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <p className="text-body font-bold text-ink">월간 학습 리포트</p>
          <Link
            href={`/admin/members/${id}`}
            className="inline-flex items-center gap-1 px-2 py-1 text-body text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden />
            닫기
          </Link>
        </div>
      </div>
      <main className="mx-auto max-w-6xl px-6 py-6">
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
          <p className="border border-rule bg-white px-4 py-10 text-center text-body text-muted">
            이 계정은 아직 명부 학생과 연결되지 않았습니다. 회원 상세에서 먼저 연결하세요.
          </p>
        )}
        {state.kind === "ok" && <ReportView data={state.data} correctionHref="/admin/reports?tab=checkout" />}
      </main>
    </div>
  );
}
