"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BaseModal } from "@/components/common/BaseModal";
import { Button } from "@/components/common/Button";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { useToast } from "@/components/common/Toast";
import { createBrowserClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import { getLinkBoard, linkReportStudents, unlinkReportStudent } from "@/domains/report/service";
import type { LinkBoard, LinkBoardAccount, ReportLinkCandidate } from "@/domains/report/model";
import { MatchTag, StudentSearch, candidateMeta } from "./StudentPicker";

type RowPick = { checked: boolean; target: ReportLinkCandidate | null; searching: boolean; term: string };

const accountMeta = (a: LinkBoardAccount) =>
  [a.phoneLast4 ? `…${a.phoneLast4}` : null, a.school, a.grade ? `${a.grade}학년` : null].filter(Boolean).join(" · ");

/** 번호가 같은 후보가 하나뿐이면 미리 골라 두고 체크한다. 이름만 같으면 원장이 고른다 */
function initialPick(candidates: ReportLinkCandidate[]): RowPick {
  const phone = candidates.filter((c) => c.match === "phone");
  if (phone.length === 1) return { checked: true, target: phone[0], searching: false, term: "" };
  return { checked: false, target: null, searching: candidates.length === 0, term: "" };
}

/**
 * 계정 일괄 연결 (2026-12-01). 원장이 주 1회~월 1회 몰아서 하는 작업이라 한 화면에서 고르고 한 번에 확정한다.
 * 연결은 확인 창에서 짝 목록을 다시 보여 준 뒤에만 저장한다. 해제도 확인 창을 거친다.
 */
export function AccountLinkCard({ onUnlinkedCount }: { onUnlinkedCount?: (n: number) => void }) {
  const { toast } = useToast();
  const [board, setBoard] = useState<LinkBoard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [picks, setPicks] = useState<Record<string, RowPick>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<{ account: LinkBoardAccount; student: ReportLinkCandidate } | null>(
    null
  );

  const load = useCallback(async () => {
    try {
      const b = await getLinkBoard(createBrowserClient());
      setBoard(b);
      setPicks(Object.fromEntries(b.unlinked.map((u) => [u.account.id, initialPick(u.candidates)])));
      setLoadError(false);
      onUnlinkedCount?.(b.unlinked.length);
    } catch (e) {
      logger.exception(e, "계정 연결 목록 조회 실패");
      setLoadError(true);
    }
  }, [onUnlinkedCount]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- 첫 진입 조회
  }, [load]);

  const setPick = (id: string, patch: Partial<RowPick>) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...patch } }));

  // 같은 명부 학생을 두 줄에서 고르면 둘 다 막는다
  const dupKeys = useMemo(() => {
    const count = new Map<string, number>();
    Object.values(picks).forEach((p) => p.target && count.set(p.target.key, (count.get(p.target.key) ?? 0) + 1));
    return new Set([...count].filter(([, n]) => n > 1).map(([k]) => k));
  }, [picks]);

  const selected = (board?.unlinked ?? [])
    .map((u) => ({ account: u.account, pick: picks[u.account.id] }))
    .filter((x) => x.pick?.checked && x.pick.target && !dupKeys.has(x.pick.target.key)) as {
    account: LinkBoardAccount;
    pick: RowPick & { target: ReportLinkCandidate };
  }[];

  const confirmLink = async () => {
    setBusy(true);
    const r = await linkReportStudents(
      createBrowserClient(),
      selected.map((s) => ({ studentKey: s.pick.target.key, profileId: s.account.id }))
    );
    setBusy(false);
    setReviewOpen(false);
    if (r.failed.length) toast(`${r.linked}명 연결, ${r.failed.length}명 실패: ${r.failed[0].error}`, "error");
    else toast(`${r.linked}명을 연결했습니다.`, "success");
    void load();
  };

  const confirmUnlink = async () => {
    if (!unlinkTarget) return;
    setBusy(true);
    const r = await unlinkReportStudent(createBrowserClient(), unlinkTarget.student.key, unlinkTarget.account.id);
    setBusy(false);
    setUnlinkTarget(null);
    if (!r.success) toast(r.error, "error");
    else toast("연결을 해제했습니다.", "success");
    void load();
  };

  return (
    <section aria-label="계정 연결">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-caption text-muted">
          홈페이지에 가입한 재원생 계정을 명부 학생과 짝지어야 학생이 로그인해서 자기 리포트를 봅니다. 번호가 같은 학생은
          미리 골라 두었습니다. 이름만 같은 학생은 학교·좌석을 보고 골라 주세요.
        </p>
        {board && (
          <Button size="sm" onClick={() => setReviewOpen(true)} disabled={busy || selected.length === 0}>
            선택한 {selected.length}명 연결
          </Button>
        )}
      </div>

      {loadError ? (
        <div className="border border-rule bg-white px-3 py-8 text-center">
          <p className="text-body text-ink">계정 목록을 불러오지 못했습니다.</p>
          <div className="mt-3">
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              다시 시도
            </Button>
          </div>
        </div>
      ) : !board ? (
        <p className="border border-rule bg-white px-3 py-8 text-center text-body text-muted">불러오는 중…</p>
      ) : (
        <div className="space-y-3">
          <p className="text-secondary text-muted tabular-nums">
            연결 안 됨 {board.unlinked.length}명 · 연결됨 {board.linked.length}명
          </p>

          {board.unlinked.length === 0 ? (
            <p className="border border-rule bg-white px-3 py-6 text-center text-body text-muted">
              모든 재원생 계정이 연결되어 있습니다.
            </p>
          ) : (
            <ul className="border border-rule bg-white">
              <li className="hidden grid-cols-[2rem_1fr_1.4fr] gap-3 border-b border-rule bg-stone px-3 py-2 text-caption text-muted sm:grid">
                <span />
                <span>홈페이지 계정</span>
                <span>명부 학생</span>
              </li>
              {board.unlinked.map(({ account, candidates }) => {
                const pick = picks[account.id];
                if (!pick) return null;
                const dup = !!pick.target && dupKeys.has(pick.target.key);
                return (
                  <li
                    key={account.id}
                    className={`grid grid-cols-[2rem_1fr] gap-x-3 gap-y-2 border-b border-rule px-3 py-3 last:border-b-0 transition-colors duration-200 sm:grid-cols-[2rem_1fr_1.4fr] ${
                      pick.checked && pick.target && !dup ? "bg-teal/5" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={pick.checked}
                      disabled={!pick.target || dup || busy}
                      onChange={(e) => setPick(account.id, { checked: e.target.checked })}
                      aria-label={`${account.name} 연결 선택`}
                      className="mt-1 h-4 w-4 cursor-pointer"
                    />
                    <div>
                      <p className="text-body font-medium text-ink">{account.name}</p>
                      {accountMeta(account) && <p className="text-caption text-muted">{accountMeta(account)}</p>}
                    </div>
                    <div className="col-start-2 sm:col-start-3">
                      {pick.target && !pick.searching ? (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-body text-ink">{pick.target.name}</span>
                          <MatchTag match={pick.target.match} />
                          <span className="text-caption text-muted">{candidateMeta(pick.target)}</span>
                          <button
                            type="button"
                            onClick={() => setPick(account.id, { target: null, checked: false, searching: candidates.length === 0 })}
                            className="text-caption text-muted underline hover:text-ink transition-colors duration-200 cursor-pointer"
                          >
                            바꾸기
                          </button>
                          {dup && <p className="w-full text-caption text-[var(--color-status-error)]">다른 계정에서도 이 학생을 골랐습니다.</p>}
                        </div>
                      ) : !pick.searching && candidates.length > 0 ? (
                        <div className="space-y-1">
                          {candidates.map((c) => (
                            <button
                              key={c.key}
                              type="button"
                              onClick={() => setPick(account.id, { target: c, checked: true })}
                              className="flex w-full flex-wrap items-center gap-x-2 border border-rule px-2 py-1.5 text-left hover:border-navy transition-colors duration-200 cursor-pointer"
                            >
                              <span className="text-body text-ink">{c.name}</span>
                              <MatchTag match={c.match} />
                              <span className="text-caption text-muted">{candidateMeta(c)}</span>
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setPick(account.id, { searching: true })}
                            className="text-caption text-muted underline hover:text-ink transition-colors duration-200 cursor-pointer"
                          >
                            목록에 없으면 명부에서 찾기
                          </button>
                        </div>
                      ) : (
                        <div>
                          {candidates.length === 0 && (
                            <p className="mb-1 text-caption text-muted">번호·이름이 같은 명부 학생이 없습니다.</p>
                          )}
                          <StudentSearch
                            students={board.freeStudents}
                            term={pick.term}
                            onTerm={(v) => setPick(account.id, { term: v })}
                            onPick={(c) => setPick(account.id, { target: c, checked: true, searching: false, term: "" })}
                            disabled={busy}
                          />
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {board.unlinked.length > 5 && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setReviewOpen(true)} disabled={busy || selected.length === 0}>
                선택한 {selected.length}명 연결
              </Button>
            </div>
          )}

          {board.linked.length > 0 && (
            <details className="border border-rule bg-white">
              <summary className="cursor-pointer px-3 py-2 text-body text-ink hover:bg-stone transition-colors duration-200">
                연결된 {board.linked.length}명 보기
              </summary>
              <ul className="border-t border-rule">
                {board.linked.map(({ account, student }) => (
                  <li
                    key={account.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule px-3 py-2 last:border-b-0"
                  >
                    <span className="text-body text-ink">{account.name}</span>
                    <span className="text-caption text-muted">↔ 명부 {student.name}</span>
                    <span className="flex-1 text-caption text-muted">{candidateMeta(student)}</span>
                    <button
                      type="button"
                      onClick={() => setUnlinkTarget({ account, student })}
                      disabled={busy}
                      className="text-caption text-muted underline hover:text-ink transition-colors duration-200 cursor-pointer"
                    >
                      해제
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <BaseModal isOpen={reviewOpen} onClose={() => setReviewOpen(false)} maxWidth="lg" ariaLabel="연결 확인">
        <div className="bg-white p-5">
          <h3 className="text-subhead font-bold text-ink">{selected.length}명을 연결할까요?</h3>
          <p className="mt-1 text-caption text-muted">왼쪽 계정으로 로그인하면 오른쪽 명부 학생의 리포트가 보입니다.</p>
          <div className="mt-3 max-h-80 overflow-y-auto border border-rule">
            <div className="grid grid-cols-2 gap-3 border-b border-rule bg-stone px-3 py-1.5 text-caption text-muted">
              <span>홈페이지 계정</span>
              <span>명부 학생</span>
            </div>
            <ul>
              {selected.map(({ account, pick }) => (
                <li key={account.id} className="grid grid-cols-2 gap-3 border-b border-rule px-3 py-2 last:border-b-0">
                  <div>
                    <p className="text-body text-ink">{account.name}</p>
                    {accountMeta(account) && <p className="text-caption text-muted">{accountMeta(account)}</p>}
                  </div>
                  <div>
                    <p className="flex flex-wrap items-center gap-x-2 text-body text-ink">
                      {pick.target.name} <MatchTag match={pick.target.match} />
                    </p>
                    {candidateMeta(pick.target) && <p className="text-caption text-muted">{candidateMeta(pick.target)}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setReviewOpen(false)} disabled={busy}>
              취소
            </Button>
            <Button size="sm" onClick={confirmLink} disabled={busy}>
              {busy ? "연결 중…" : `${selected.length}명 연결 확정`}
            </Button>
          </div>
        </div>
      </BaseModal>

      <ConfirmModal
        isOpen={!!unlinkTarget}
        onClose={() => setUnlinkTarget(null)}
        onConfirm={confirmUnlink}
        title="연결을 해제할까요?"
        description={
          unlinkTarget
            ? `"${unlinkTarget.account.name}" 계정과 명부 "${unlinkTarget.student.name}"의 연결을 끊습니다. 학생 화면에서 리포트가 사라지고, 리포트 데이터는 그대로입니다.`
            : ""
        }
        confirmText="해제"
        variant="danger"
        isLoading={busy}
      />
    </section>
  );
}
