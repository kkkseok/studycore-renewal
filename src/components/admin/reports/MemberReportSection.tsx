"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Maximize2 } from "lucide-react";
import { Button } from "@/components/common/Button";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { useToast } from "@/components/common/Toast";
import { deltaSentence, fmtHM, ymLabel } from "@/components/report/format";
import { createBrowserClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import { computeMonth } from "@/domains/report/calc/aggregate";
import {
  getFreeReportStudents,
  getLinkCandidates,
  getMemberReport,
  linkReportStudent,
  previousMonth,
  unlinkReportStudent,
} from "@/domains/report/service";
import type { ReportLinkCandidate, ReportViewData } from "@/domains/report/model";
import { MatchTag, StudentSearch, candidateMeta } from "./StudentPicker";

/**
 * 회원 상세의 학습 리포트 — 짧은 요약만 (2026-12-01 개선).
 * 상담 때 학생에게 보여 줄 화면은 "상담 화면 열기"(/admin/members/[id]/report, 관리 버튼·회원 정보 없음).
 * 연결 전이면 후보(번호 일치 → 이름 일치)를 대조해서 확인 후 연결. 여러 명은 학습 리포트 → 계정 연결에서 한꺼번에.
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
  const [confirmLink, setConfirmLink] = useState<ReportLinkCandidate | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [free, setFree] = useState<ReportLinkCandidate[] | null>(null);
  const [term, setTerm] = useState("");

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
      const candidates = await getLinkCandidates(supabase, { id: memberId, name: memberName, phone: memberPhone });
      setState({ kind: "unlinked", candidates });
      if (!candidates.some((c) => !c.linkedProfileId)) setFree(await getFreeReportStudents(supabase));
    } catch (e) {
      logger.exception(e, "회원 상세 학습 리포트 조회 실패");
      setState({ kind: "error" });
    }
  }, [memberId, memberName, memberPhone]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- 첫 진입 조회
  }, [load]);

  const link = async () => {
    if (!confirmLink) return;
    setBusy(true);
    const r = await linkReportStudent(createBrowserClient(), confirmLink.key, memberId);
    setBusy(false);
    setConfirmLink(null);
    if (!r.success) {
      toast(r.error, "error");
      return;
    }
    toast("리포트를 연결했습니다.", "success");
    setTerm("");
    void load();
  };

  const unlink = async () => {
    if (state.kind !== "linked") return;
    setBusy(true);
    const r = await unlinkReportStudent(createBrowserClient(), state.data.student.key, memberId);
    setBusy(false);
    setConfirmUnlink(false);
    if (!r.success) {
      toast(r.error, "error");
      return;
    }
    toast("연결을 해제했습니다.", "success");
    void load();
  };

  const phoneLast4 = (memberPhone ?? "").replace(/\D/g, "").slice(-4);

  return (
    <section className="border border-rule bg-white p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-subhead font-bold text-ink">학습 리포트</h2>
        {state.kind === "linked" && (
          <Link
            href={`/admin/members/${memberId}/report`}
            className="inline-flex items-center gap-1.5 border border-navy bg-navy px-3 py-1.5 text-body font-medium text-white hover:bg-white hover:text-navy transition-colors duration-200 cursor-pointer"
          >
            <Maximize2 className="h-4 w-4" aria-hidden />
            상담 화면 열기
          </Link>
        )}
      </div>

      {state.kind === "loading" && <p className="py-4 text-body text-muted">불러오는 중…</p>}

      {state.kind === "error" && (
        <div className="py-4">
          <p className="text-body text-ink">리포트를 불러오지 못했습니다.</p>
          <div className="mt-2">
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              다시 시도
            </Button>
          </div>
        </div>
      )}

      {state.kind === "linked" && (
        <LinkedSummary data={state.data} onUnlink={() => setConfirmUnlink(true)} busy={busy} />
      )}

      {state.kind === "unlinked" && (
        <div>
          <p className="text-body text-ink">
            <span className="font-medium">연결 안 됨</span>
            <span className="text-muted">
              {" "}
              · 이 계정: {memberName}
              {phoneLast4 && ` · …${phoneLast4}`}
            </span>
          </p>
          <p className="mt-1 text-caption text-muted">
            명부 학생과 연결해야 리포트가 보입니다. 여러 명은{" "}
            <Link href="/admin/reports#account-link" className="text-navy underline hover:text-teal-dark transition-colors duration-200 cursor-pointer">
              학습 리포트 → 계정 연결
            </Link>
            에서 한꺼번에 할 수 있습니다.
          </p>

          {state.candidates.length > 0 && (
            <ul className="mt-3 border border-rule">
              {state.candidates.map((c) => (
                <li
                  key={c.key}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule px-3 py-2 last:border-b-0"
                >
                  <span className="text-body font-medium text-ink">{c.name}</span>
                  <MatchTag match={c.match} />
                  <span className="flex-1 text-caption text-muted">{candidateMeta(c)}</span>
                  {c.linkedProfileId ? (
                    <span className="text-caption text-muted">다른 계정에 연결됨</span>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => setConfirmLink(c)} disabled={busy}>
                      이 학생과 연결
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {free && !state.candidates.some((c) => !c.linkedProfileId) && (
            <div className="mt-3">
              <p className="mb-1 text-caption text-muted">
                번호·이름이 같은 명부 학생이 없습니다. 명부 이름이 다르게 적혀 있으면 직접 찾으세요.
              </p>
              <StudentSearch
                students={free}
                term={term}
                onTerm={setTerm}
                onPick={(c) => setConfirmLink(c)}
                disabled={busy}
              />
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        isOpen={!!confirmLink}
        onClose={() => setConfirmLink(null)}
        onConfirm={link}
        title="이 학생과 연결할까요?"
        description={
          confirmLink
            ? `홈페이지 계정 "${memberName}${phoneLast4 ? ` …${phoneLast4}` : ""}" ↔ 명부 "${confirmLink.name}${
                candidateMeta(confirmLink) ? ` (${candidateMeta(confirmLink)})` : ""
              }". 연결하면 학생이 로그인해서 이 리포트를 봅니다.`
            : ""
        }
        confirmText="연결"
        isLoading={busy}
      />
      <ConfirmModal
        isOpen={confirmUnlink}
        onClose={() => setConfirmUnlink(false)}
        onConfirm={unlink}
        title="연결을 해제할까요?"
        description="학생 화면에서 리포트가 사라집니다. 리포트 데이터는 지워지지 않고, 다시 연결할 수 있습니다."
        confirmText="해제"
        variant="danger"
        isLoading={busy}
      />
    </section>
  );
}

/** 연결됨: 최근 달 한 줄 요약 + 연결 정보 */
function LinkedSummary({ data, onUnlink, busy }: { data: ReportViewData; onUnlink: () => void; busy: boolean }) {
  const summary = useMemo(() => {
    const months = Object.keys(data.student.months).sort();
    const month = months[months.length - 1];
    if (!month) return null;
    const getCorr = (_k: string, date: string) => data.corrections[date] ?? null;
    const ds = { openDays: data.openDays };
    const cur = computeMonth(data.student, month, ds, getCorr);
    const prev = computeMonth(data.student, previousMonth(month), ds, getCorr);
    return cur ? { month, cur, delta: deltaSentence(cur.totalNetSec, prev?.totalNetSec) } : null;
  }, [data]);

  const p = data.student.profile;
  const info = [p?.school, p?.grade, data.student.seat ? `${data.student.seat}번 좌석` : null].filter(Boolean).join(" · ");

  return (
    <div className="space-y-3">
      {summary ? (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 bg-stone px-4 py-3">
          <span className="text-body text-muted">{ymLabel(summary.month)} 순공부</span>
          <span className="text-fluid-h3 font-bold tabular-nums text-ink">{fmtHM(summary.cur.totalNetSec)}</span>
          <span className={`text-body ${summary.delta.tone === "up" ? "text-teal-dark" : "text-muted"}`}>
            {summary.delta.text}
          </span>
          <span className="text-body text-muted">
            출석 {summary.cur.attendanceDays}/{summary.cur.openDays}일
            {summary.cur.provisionalDays > 0 && ` · 확인 필요 ${summary.cur.provisionalDays}일`}
          </span>
        </div>
      ) : (
        <p className="bg-stone px-4 py-3 text-body text-muted">아직 학습 기록이 없습니다.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-muted">
          연결된 명부 학생: <span className="text-ink">{data.student.name}</span>
          {info && ` (${info})`}
        </p>
        <button
          type="button"
          onClick={onUnlink}
          disabled={busy}
          className="text-caption text-muted underline hover:text-ink transition-colors duration-200 cursor-pointer disabled:cursor-default"
        >
          연결 해제
        </button>
      </div>
    </div>
  );
}
