"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/common/Button";
import { Badge } from "@/components/common/Badge";
import { useToast } from "@/components/common/Toast";
import { ReportView } from "@/components/report/ReportView";
import { createBrowserClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import {
  getLinkCandidates,
  getMemberReport,
  linkReportStudent,
  unlinkReportStudent,
} from "@/domains/report/service";
import type { ReportLinkCandidate, ReportViewData } from "@/domains/report/model";

/**
 * 회원 상세의 학습 리포트 (원장 상담용).
 * 리포트 학생과 연결돼 있으면 리포트를, 아니면 연결 후보(학생 번호 일치 → 이름 일치)를 보여 준다.
 */
export function MemberReportSection({
  member,
}: {
  member: { id: string; name: string; phone: string | null };
}) {
  const { toast } = useToast();
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "linked"; data: ReportViewData }
    | { kind: "unlinked"; candidates: ReportLinkCandidate[] }
  >({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  // 부모가 매 렌더마다 새 객체를 넘겨도 다시 조회하지 않도록 값으로 의존
  const { id: memberId, name: memberName, phone: memberPhone } = member;
  const load = useCallback(async () => {
    const supabase = createBrowserClient();
    try {
      const data = await getMemberReport(supabase, memberId);
      if (data) {
        setState({ kind: "linked", data });
        return;
      }
      setState({
        kind: "unlinked",
        candidates: await getLinkCandidates(supabase, { id: memberId, name: memberName, phone: memberPhone }),
      });
    } catch (e) {
      logger.exception(e, "회원 상세 학습 리포트 조회 실패");
      setState({ kind: "error" });
    }
  }, [memberId, memberName, memberPhone]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- 첫 진입 조회
  }, [load]);

  const link = async (key: string) => {
    setBusy(true);
    const r = await linkReportStudent(createBrowserClient(), key, memberId);
    setBusy(false);
    if (!r.success) {
      toast(r.error, "error");
      return;
    }
    toast("리포트를 연결했습니다.", "success");
    void load();
  };

  const unlink = async (key: string) => {
    setBusy(true);
    const r = await unlinkReportStudent(createBrowserClient(), key, memberId);
    setBusy(false);
    if (!r.success) {
      toast(r.error, "error");
      return;
    }
    toast("연결을 해제했습니다.", "success");
    void load();
  };

  return (
    <section className="border border-rule bg-white p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-subhead font-bold text-ink">학습 리포트</h2>
        {state.kind === "linked" && (
          <Button size="sm" variant="ghost" onClick={() => unlink(state.data.student.key)} disabled={busy}>
            연결 해제
          </Button>
        )}
      </div>

      {state.kind === "loading" && <p className="py-6 text-center text-body text-muted">불러오는 중…</p>}

      {state.kind === "error" && (
        <div className="py-6 text-center">
          <p className="text-body text-ink">리포트를 불러오지 못했습니다.</p>
          <div className="mt-2">
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              다시 시도
            </Button>
          </div>
        </div>
      )}

      {state.kind === "linked" && <ReportView data={state.data} />}

      {state.kind === "unlinked" && (
        <div>
          <p className="text-body text-ink">이 계정은 아직 리포트 학생과 연결되지 않았습니다.</p>
          <p className="mt-1 text-caption text-muted">
            학생 휴대폰 번호가 같은 학생을 먼저, 이름이 같은 학생을 다음에 보여 줍니다. 맞는 학생을 확인하고 연결하세요.
          </p>
          {state.candidates.length === 0 ? (
            <p className="mt-4 border border-rule px-3 py-6 text-center text-body text-muted">
              후보가 없습니다. 학생 명부에 이 학생이 있는지, 홈페이지 회원 정보의 이름·연락처가 명부와 같은지 확인하세요.
            </p>
          ) : (
            <ul className="mt-4 border border-rule">
              {state.candidates.map((c) => (
                <li
                  key={c.key}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule px-3 py-2 last:border-b-0"
                >
                  <span className="text-body font-medium text-ink">{c.name}</span>
                  <Badge variant={c.match === "phone" ? "success" : "neutral"}>
                    {c.match === "phone" ? "번호 일치" : "이름만 일치"}
                  </Badge>
                  <span className="flex-1 text-caption text-muted">
                    {[c.grade, c.school, c.seat ? `${c.seat}번 좌석` : null, c.status].filter(Boolean).join(" · ")}
                  </span>
                  {c.linkedProfileId ? (
                    <span className="text-caption text-muted">다른 계정에 연결됨</span>
                  ) : (
                    <Button size="sm" onClick={() => link(c.key)} disabled={busy}>
                      연결
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
