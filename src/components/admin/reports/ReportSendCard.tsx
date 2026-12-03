"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminSearchInput, AdminSelect, AdminToolbar } from "@/components/admin/AdminList";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { BaseModal } from "@/components/common/BaseModal";
import { Button } from "@/components/common/Button";
import { useToast } from "@/components/common/Toast";
import { createBrowserClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import {
  collectCheckoutFlags,
  getReportSendRecords,
  reportRecipients,
  revokeReportLink,
  type ReportRecipient,
} from "@/domains/report/service";
import type { ReportAudience, ReportCorrection, ReportDataset, ReportSendRecord } from "@/domains/report/model";
import { ymLabel } from "./ExcelPicker";

const POLL_MS = 3000;
const RECENT_SEND_MONTHS = 2;
/** "2026-11" → "11월" */
const monthOnly = (ym: string) => `${Number(ym.slice(5, 7))}월`;
const MAX_POLLS = 100; // 약 5분

type CellState =
  | { kind: "skip"; text: string }
  | { kind: "todo" }
  | { kind: "pending" }
  | { kind: "failed"; error: string }
  | { kind: "sent"; record: ReportSendRecord };

function cellState(r: ReportRecipient, rec: ReportSendRecord | undefined): CellState {
  if (!r.phone) return { kind: "skip", text: r.skip === "same-as-guardian" ? "보호자와 같은 번호" : "번호 없음" };
  if (!rec) return { kind: "todo" };
  if (rec.status === "pending") return { kind: "pending" };
  if (rec.status === "failed") return { kind: "failed", error: rec.error ?? "발송 실패" };
  return { kind: "sent", record: rec };
}

/**
 * 월간 리포트 알림톡 발송 (Phase 15 단계 4)
 * 화면의 목록은 미리보기다. 실제 대상·번호·본문은 서버(/api/notify type "report")가 다시 계산한다.
 */
export function ReportSendCard({
  dataset,
  corrections,
  onGoCheckout,
}: {
  dataset: ReportDataset;
  corrections: Record<string, ReportCorrection>;
  /** 확인 안 한 퇴실 미체크가 있을 때 "보정하러 가기" — 보고 있던 발송 월을 넘긴다 */
  onGoCheckout: (month: string) => void;
}) {
  const { toast } = useToast();
  const months = useMemo(() => dataset.months.slice().reverse(), [dataset.months]);
  const [month, setMonth] = useState(months[0] ?? "");
  // 예전 달 리포트를 실수로 보내지 않게 최근 두 달만 고르게 하고, 더 예전 달은 "이전 달 보기"로
  const [showOlder, setShowOlder] = useState(false);
  const selectableMonths = showOlder ? months : months.slice(0, RECENT_SEND_MONTHS);
  // 보내기 전에 알리기만 한다(막지 않음): 보정 전에 보내면 임시 시간이 들어간 리포트가 나간다
  const pendingCheckout = useMemo(
    () => (month ? collectCheckoutFlags(dataset, corrections, month).filter((f) => !f.corrected).length : 0),
    [dataset, corrections, month]
  );
  const [records, setRecords] = useState<ReportSendRecord[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [term, setTerm] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [revoking, setRevoking] = useState<{ linkId: string; label: string } | null>(null);
  const [polls, setPolls] = useState(0);

  // 마지막 요청만 반영한다: 느린 이전 달 응답이 늦게 도착해 지금 고른 달의 발송 기록·건수를 덮은 적이 있다
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    if (!month) return;
    const seq = ++loadSeq.current;
    try {
      const next = await getReportSendRecords(createBrowserClient(), month);
      if (seq !== loadSeq.current) return;
      setRecords(next);
      setLoadError(false);
    } catch (e) {
      if (seq !== loadSeq.current) return;
      logger.exception(e, "admin/reports 발송 기록 조회 실패");
      setLoadError(true);
    }
  }, [month]);

  // 발송·링크 폐기가 끝난 뒤의 재조회는 시작할 때의 달이 아니라 지금 고른 달을 읽는다
  // (11월 발송을 기다리는 동안 10월로 바꾸면 11월 기록이 10월 화면을 덮었다)
  const latestLoad = useRef(load);
  useEffect(() => {
    latestLoad.current = load;
    setRecords(null); // 월이 바뀌면 이전 월 기록을 지운다
    setPolls(0);
    void load();
  }, [load]);

  // 보내는 중인 건이 있으면 몇 초마다 다시 읽는다 (발송은 서버에서 응답 뒤에 이어진다)
  const hasPending = !!records?.some((r) => r.status === "pending");
  useEffect(() => {
    if (!hasPending || polls >= MAX_POLLS) return;
    const t = setTimeout(() => {
      setPolls((n) => n + 1);
      void load();
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [hasPending, polls, load]);

  const byTarget = useMemo(
    () => new Map((records ?? []).map((r) => [`${r.studentKey}|${r.audience}`, r])),
    [records]
  );

  const rows = useMemo(
    () =>
      dataset.students
        .filter((s) => s.months[month])
        .map((s) => ({ key: s.key || s.name, name: s.name, seat: s.seat, recipients: reportRecipients(s) }))
        .sort((a, b) => a.name.localeCompare(b.name, "ko")),
    [dataset.students, month]
  );

  const counts = useMemo(() => {
    const c = { todo: 0, sent: 0, failed: 0, pending: 0, skip: 0, sendGuardian: 0, sendStudent: 0 };
    rows.forEach((row) =>
      row.recipients.forEach((r) => {
        const st = cellState(r, byTarget.get(`${row.key}|${r.audience}`));
        if (st.kind === "skip") {
          if (r.skip === "no-phone") c.skip++;
          return;
        }
        c[st.kind]++;
        // 보낼 건 = 아직 안 보낸 것 + 실패한 것 (버튼이 보내는 범위와 같게)
        if (st.kind === "todo" || st.kind === "failed") {
          if (r.audience === "guardian") c.sendGuardian++;
          else c.sendStudent++;
        }
      })
    );
    return c;
  }, [rows, byTarget]);
  const toSend = counts.todo + counts.failed;

  const visible = rows.filter((r) => !term.trim() || r.name.includes(term.trim()));

  const send = async () => {
    setConfirmOpen(false);
    setSending(true);
    try {
      const res = await fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "report", month }),
      });
      const r = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; queued?: number };
      if (!res.ok || !r.success) toast(r.error || "발송하지 못했습니다.", "error");
      else if (!r.queued) toast("보낼 대상이 없습니다. 이미 보냈거나 보내는 중입니다.", "info");
      else toast(`${r.queued}건 발송을 시작했습니다. 결과가 아래에 차례로 표시됩니다.`, "success");
    } catch (e) {
      logger.exception(e, "리포트 발송 요청 실패");
      toast("발송 요청을 보내지 못했습니다.", "error");
    } finally {
      setSending(false);
      setPolls(0);
      void latestLoad.current();
    }
  };

  const revoke = async () => {
    if (!revoking) return;
    const r = await revokeReportLink(createBrowserClient(), revoking.linkId);
    setRevoking(null);
    if (!r.success) toast(r.error, "error");
    else toast("링크를 폐기했습니다. 그 링크로는 더 이상 열리지 않습니다.", "success");
    void latestLoad.current();
  };

  // ── 시험 발송: 고른 학생의 리포트를 원장이 입력한 번호 하나로 (발송 기록·건수에 넣지 않음) ──
  const [testOpen, setTestOpen] = useState(false);
  const [testKey, setTestKey] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const testPhoneOk = /^01[0-9]{8,9}$/.test(testPhone.replace(/\D/g, ""));

  const openTest = () => {
    setTestKey((k) => (rows.some((r) => r.key === k) ? k : rows[0]?.key ?? ""));
    setTestResult(null);
    setTestOpen(true);
  };

  const sendTest = async () => {
    setTestBusy(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "report_test", month, studentKey: testKey, phone: testPhone }),
      });
      const r = (await res.json().catch(() => ({}))) as { success?: boolean; sentVia?: string | null; error?: string };
      setTestResult(
        r.success
          ? { ok: true, text: `${r.sentVia === "sms" ? "문자(LMS)" : "알림톡"}로 보냈습니다. 받은 메시지의 링크가 열리는지 확인해 주세요.` }
          : { ok: false, text: r.error || "보내지 못했습니다." }
      );
    } catch (e) {
      logger.exception(e, "리포트 시험 발송 요청 실패");
      setTestResult({ ok: false, text: "요청을 보내지 못했습니다." });
    } finally {
      setTestBusy(false);
    }
  };

  const audienceLabel = (a: ReportAudience) => (a === "guardian" ? "보호자" : "학생");

  const renderCell = (rowName: string, r: ReportRecipient, st: CellState) => {
    switch (st.kind) {
      case "skip":
        return <span className="text-caption text-muted">{st.text}</span>;
      case "todo":
        return <span className="text-caption text-ink">보낼 예정</span>;
      case "pending":
        return <span className="text-caption text-[var(--color-status-info)]">보내는 중…</span>;
      case "failed":
        return (
          <span className="text-caption text-[var(--color-status-error)]" title={st.error}>
            실패 · 다시 보냄
          </span>
        );
      case "sent": {
        const link = st.record.link;
        const via = st.record.sentVia === "sms" ? "문자" : "알림톡";
        if (link?.revokedAt) return <span className="text-caption text-muted">{via} · 링크 폐기함</span>;
        if (link && Date.parse(link.expiresAt) <= Date.now())
          return <span className="text-caption text-muted">{via} · 기간 지남</span>;
        return (
          <span className="inline-flex flex-wrap items-center gap-x-2 text-caption text-teal-dark">
            {via} · {link && link.openCount > 0 ? `열람 ${link.openCount}회` : "안 열어 봄"}
            {st.record.linkId && (
              <button
                type="button"
                onClick={() =>
                  setRevoking({ linkId: st.record.linkId!, label: `${rowName} ${audienceLabel(r.audience)}` })
                }
                className="text-muted underline hover:text-ink transition-colors duration-200 cursor-pointer"
              >
                폐기
              </button>
            )}
          </span>
        );
      }
    }
  };

  if (!months.length) return null;

  return (
    <section aria-label="리포트 알림톡 발송">
      <p className="mb-3 text-caption text-muted">
        그 달 출결이 있는 학생의 보호자·학생 번호(명부 기준)로 개인 링크를 보냅니다. 이미 보낸 사람에게는 다시
        보내지 않고, 실패한 건만 다시 보냅니다. 링크는 보낸 날부터 60일 동안 열립니다.
      </p>
      {pendingCheckout > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-[var(--color-status-warning-border)] bg-[var(--color-status-warning-bg)] px-3 py-2">
          <p className="text-body text-ink">
            <span className="font-bold">{ymLabel(month)} 퇴실 미체크 {pendingCheckout}건</span>
            <span className="text-muted">이 아직 확인 전이에요. 보정한 뒤 보내면 리포트 시간이 더 정확합니다.</span>
          </p>
          <button
            type="button"
            onClick={() => onGoCheckout(month)}
            className="text-body font-medium text-navy underline hover:text-teal-dark transition-colors duration-200 cursor-pointer"
          >
            보정하러 가기
          </button>
        </div>
      )}
      {/* 고른 달과 대상 학생 수를 제목으로. "건" = 받는 번호 수(학생 한 명당 보호자·학생) */}
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3 border border-rule bg-white px-4 py-3">
        <div>
          <p className="text-subhead font-bold text-ink">
            {monthOnly(month)} 발송 대상 <span className="tabular-nums">{rows.length}명</span>
          </p>
          <p className="mt-0.5 text-body tabular-nums text-muted">
            보낼 <span className="font-medium text-ink">{toSend}건</span>
            {toSend > 0 && ` (보호자 ${counts.sendGuardian} · 학생 ${counts.sendStudent})`}
            {counts.failed > 0 && ` · 그중 실패 ${counts.failed}건 다시 보냄`}
            {` · 보냄 ${counts.sent}건`}
            {counts.pending > 0 && ` · 보내는 중 ${counts.pending}건`}
            {counts.skip > 0 && ` · 번호 없음 ${counts.skip}건`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={openTest} disabled={sending || rows.length === 0}>
            시험 발송
          </Button>
          <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={sending || toSend === 0 || !records || loadError}>
            {sending ? "보내는 중…" : `전체 미발송 ${toSend}건 보내기`}
          </Button>
        </div>
      </div>

      <AdminToolbar>
        <AdminSelect value={month} onChange={(e) => setMonth(e.target.value)} aria-label="발송 월">
          {selectableMonths.map((m) => (
            <option key={m} value={m}>
              {ymLabel(m)}
            </option>
          ))}
        </AdminSelect>
        {!showOlder && months.length > RECENT_SEND_MONTHS && (
          <button
            type="button"
            onClick={() => setShowOlder(true)}
            className="text-caption text-muted underline hover:text-ink transition-colors duration-200 cursor-pointer"
          >
            이전 달 보기
          </button>
        )}
        <AdminSearchInput value={term} onChange={setTerm} placeholder="학생 이름" />
      </AdminToolbar>

      {loadError ? (
        <div className="border border-rule bg-white px-3 py-8 text-center">
          <p className="text-body text-ink">발송 기록을 불러오지 못했습니다.</p>
          <div className="mt-3">
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              다시 시도
            </Button>
          </div>
        </div>
      ) : !records ? (
        <p className="border border-rule bg-white px-3 py-8 text-center text-body text-muted">불러오는 중…</p>
      ) : visible.length === 0 ? (
        <p className="border border-rule bg-white px-3 py-8 text-center text-body text-muted">해당하는 학생이 없습니다.</p>
      ) : (
        <div className="max-h-96 overflow-y-auto border border-rule bg-white">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-stone">
              <tr className="border-b border-rule text-caption text-muted">
                <th scope="col" className="px-3 py-2 font-medium">학생</th>
                <th scope="col" className="px-3 py-2 font-medium">보호자</th>
                <th scope="col" className="px-3 py-2 font-medium">학생 번호</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.key} className="border-b border-rule last:border-b-0">
                  <td className="px-3 py-2 text-body text-ink">
                    {row.name}
                    {row.key.includes("#") && <span className="ml-1 text-caption text-muted">(좌석 {row.seat})</span>}
                  </td>
                  {row.recipients.map((r) => (
                    <td key={r.audience} className="px-3 py-2">
                      {renderCell(row.name, r, cellState(r, byTarget.get(`${row.key}|${r.audience}`)))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <BaseModal isOpen={testOpen} onClose={() => !testBusy && setTestOpen(false)} maxWidth="md" ariaLabel="시험 발송">
        <div className="bg-white p-5">
          <h3 className="text-subhead font-bold text-ink">시험 발송</h3>
          <p className="mt-1 text-caption text-muted">
            고른 학생의 {monthOnly(month)} 리포트를 입력한 번호 한 곳으로만 보냅니다. 발송 기록과 건수에는 들어가지 않고,
            링크는 7일 뒤 닫힙니다.
          </p>
          <label htmlFor="test-student" className="mt-4 block text-caption text-muted">
            리포트 학생
          </label>
          <select
            id="test-student"
            value={testKey}
            onChange={(e) => setTestKey(e.target.value)}
            className="input-admin mt-1 w-full"
            disabled={testBusy}
          >
            {rows.map((r) => (
              <option key={r.key} value={r.key}>
                {r.name}
                {r.key.includes("#") ? ` (좌석 ${r.seat})` : ""}
              </option>
            ))}
          </select>
          <label htmlFor="test-phone" className="mt-3 block text-caption text-muted">
            받을 번호 (원장님 휴대폰)
          </label>
          <input
            id="test-phone"
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="010-0000-0000"
            className="input-admin mt-1 w-full"
            disabled={testBusy}
          />
          {testPhone && !testPhoneOk && (
            <p className="mt-1 text-caption text-[var(--color-status-error)]">010으로 시작하는 휴대폰 번호를 입력해 주세요.</p>
          )}
          {testResult && (
            <p
              className={`mt-3 border px-3 py-2 text-body ${
                testResult.ok
                  ? "border-[var(--color-status-success-border)] bg-[var(--color-status-success-bg)] text-ink"
                  : "border-[var(--color-status-error-border)] bg-[var(--color-status-error-bg)] text-ink"
              }`}
            >
              {testResult.text}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setTestOpen(false)} disabled={testBusy}>
              닫기
            </Button>
            <Button size="sm" onClick={sendTest} disabled={testBusy || !testKey || !testPhoneOk}>
              {testBusy ? "보내는 중…" : "1건 보내기"}
            </Button>
          </div>
        </div>
      </BaseModal>

      <ConfirmModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={send}
        title={`${ymLabel(month)} 리포트를 보낼까요?`}
        description={`검색과 관계없이 ${ymLabel(month)} 전체에서 아직 받지 않은 ${toSend}건(실패분 포함)을 알림톡으로 보냅니다. 알림톡이 안 되면 문자로 갑니다. 보낸 뒤에는 취소할 수 없습니다.`}
        confirmText="보내기"
      />
      <ConfirmModal
        isOpen={!!revoking}
        onClose={() => setRevoking(null)}
        onConfirm={revoke}
        title="링크를 폐기할까요?"
        description={`${revoking?.label ?? ""}에게 보낸 링크가 더 이상 열리지 않습니다. 다른 받는 사람의 링크는 그대로입니다.`}
        confirmText="폐기"
        variant="danger"
      />
    </section>
  );
}
