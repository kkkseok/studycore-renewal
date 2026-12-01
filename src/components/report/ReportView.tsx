"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { computeMonth } from "@/domains/report/calc/aggregate";
import { previousMonth } from "@/domains/report/service";
import type { ClassAverage, ComputedMonth, ReportViewData } from "@/domains/report/model";
import { DayDetailModal } from "./DayDetailModal";
import { DOW, delta, dowOf, fmtHM, fmtShort, pad2, ymLabel, type Delta } from "./format";

/**
 * 월간 학습 리포트 화면 (학생 /my/report · 원장 회원 상세 · 다음 단계의 학부모 링크 공용)
 * 대시보드(report.studycore.kr) 학부모 화면의 달력 보기와 같은 숫자·같은 규칙을 쓴다.
 * 반 평균은 업로드 때 저장한 값(대시보드와 같음)을 보여 준다.
 */
export function ReportView({ data, initialMonth }: { data: ReportViewData; initialMonth?: string }) {
  const studentMonths = useMemo(() => Object.keys(data.student.months).sort(), [data.student.months]);
  const [month, setMonth] = useState(() =>
    initialMonth && data.student.months[initialMonth] ? initialMonth : studentMonths[studentMonths.length - 1]
  );
  const [openDate, setOpenDate] = useState<string | null>(null);

  const getCorr = (_key: string, date: string) => data.corrections[date] ?? null;
  const ds = { openDays: data.openDays };
  const current = month ? computeMonth(data.student, month, ds, getCorr) : null;
  const previous = month ? computeMonth(data.student, previousMonth(month), ds, getCorr) : null;
  const idx = studentMonths.indexOf(month);

  const profile = data.student.profile;
  const meta = [
    profile?.grade,
    profile?.school,
    data.student.seat ? `${data.student.seat}번 좌석` : null,
    current?.className,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-5">
      <div>
        <p className="text-subhead font-bold text-ink">{data.student.name} 학생</p>
        {meta && <p className="text-caption text-muted">{meta}</p>}
      </div>

      {!current ? (
        <p className="border border-rule bg-white px-4 py-10 text-center text-body text-muted">
          아직 학습 기록이 없습니다. 출결 기록이 쌓이면 이곳에서 월간 리포트를 볼 수 있습니다.
        </p>
      ) : (
        <>
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setMonth(studentMonths[idx - 1])}
              disabled={idx <= 0}
              aria-label="이전 달"
              className="p-2 text-ink hover:bg-stone disabled:opacity-30 transition-colors duration-200 cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <h2 className="min-w-32 text-center text-subhead font-bold text-ink">{ymLabel(month)}</h2>
            <button
              type="button"
              onClick={() => setMonth(studentMonths[idx + 1])}
              disabled={idx >= studentMonths.length - 1}
              aria-label="다음 달"
              className="p-2 text-ink hover:bg-stone disabled:opacity-30 transition-colors duration-200 cursor-pointer disabled:cursor-default"
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </div>

          <DataStatus m={current} />
          <SummaryCards m={current} prev={previous} />
          <Calendar month={month} m={current} openDays={data.openDays[month] ?? []} onOpen={setOpenDate} />
          <ClassCompare m={current} ca={data.classAverages[month] ?? null} />

          {openDate && current.days[openDate] && (
            <DayDetailModal date={openDate} day={current.days[openDate]} onClose={() => setOpenDate(null)} />
          )}
        </>
      )}
    </div>
  );
}

function DataStatus({ m }: { m: ComputedMonth }) {
  if (m.provisionalDays > 0) {
    return (
      <p className="border border-[var(--color-status-warning-border)] bg-[var(--color-status-warning-bg)] px-3 py-2 text-caption text-[var(--color-status-warning)]">
        <span className="font-bold">확인 필요한 기록 {m.provisionalDays}일</span>
        {m.correctedDays > 0 && ` · 확인 완료 ${m.correctedDays}일`} — 퇴실 기록이 없어 지금 시간은 임시로 계산되었습니다. 확인 후 더 정확한 시간으로 반영됩니다.
      </p>
    );
  }
  return (
    <p className="border border-[var(--color-status-success-border)] bg-[var(--color-status-success-bg)] px-3 py-2 text-caption text-[var(--color-status-success)]">
      <span className="font-bold">
        확정된 기록{m.correctedDays > 0 && ` · 확인 완료 ${m.correctedDays}일`}
      </span>{" "}
      — 바로 확인할 수 있는 학습 기록입니다.
    </p>
  );
}

function DeltaText({ d, onDark }: { d: Delta; onDark?: boolean }) {
  if (d.kind === "none") return <span className={onDark ? "text-on-dark-muted" : "text-muted"}>지난달 데이터 없음</span>;
  if (d.kind === "flat-zero") return <span className={onDark ? "text-on-dark-muted" : "text-muted"}>—</span>;
  const arrow = d.direction === "up" ? "▲" : d.direction === "down" ? "▼" : "·";
  const color = onDark
    ? "text-white"
    : d.direction === "up"
      ? "text-[var(--color-status-success)]"
      : d.direction === "down"
        ? "text-[var(--color-status-error)]"
        : "text-muted";
  return (
    <span className={`font-medium tabular-nums ${color}`}>
      {arrow} {d.pct}%
    </span>
  );
}

function SummaryCards({ m, prev }: { m: ComputedMonth; prev: ComputedMonth | null }) {
  const absent = m.openDays - m.attendanceDays;
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <div className="bg-navy px-4 py-3">
        <p className="text-caption text-on-dark-muted">이번 달 순공부시간</p>
        <p className="mt-1 text-fluid-h3 font-bold tabular-nums text-white">{fmtHM(m.totalNetSec)}</p>
        <p className="mt-1 text-caption text-on-dark-muted">
          지난달 대비 <DeltaText d={delta(m.totalNetSec, prev?.totalNetSec)} onDark />
        </p>
        {m.provisionalNetSec > 0 && (
          <p className="mt-1 text-caption text-on-dark-muted">
            확정 {fmtHM(m.totalNetSec - m.provisionalNetSec)} · 확인 필요 {fmtHM(m.provisionalNetSec)} 포함
          </p>
        )}
      </div>
      <div className="border border-rule bg-white px-4 py-3">
        <p className="text-caption text-muted">출석</p>
        <p className="mt-1 text-fluid-h3 font-bold tabular-nums text-ink">
          {m.attendanceDays}
          <span className="text-body font-normal text-muted"> / {m.openDays}일</span>
        </p>
        <p className="mt-1 text-caption text-muted">
          {m.provisionalDays > 0 ? `확인 필요한 기록 ${m.provisionalDays}일` : `미출석 ${absent}일`}
        </p>
      </div>
      <div className="border border-rule bg-white px-4 py-3">
        <p className="text-caption text-muted">학습일 하루 평균</p>
        <p className="mt-1 text-fluid-h3 font-bold tabular-nums text-ink">{fmtHM(m.dailyAvgSec)}</p>
        <p className="mt-1 text-caption text-muted">
          지난달 대비 <DeltaText d={delta(m.dailyAvgSec, prev?.dailyAvgSec)} />
        </p>
      </div>
      <div className="border border-rule bg-white px-4 py-3">
        <p className="text-caption text-muted">평일 / 주말 평균</p>
        <p className="mt-1 text-subhead font-bold tabular-nums text-ink">
          {fmtShort(m.weekdayAvgSec)} / {fmtShort(m.weekendAvgSec)}
        </p>
        <p className="mt-1 text-caption text-muted">학습한 날 기준</p>
      </div>
    </div>
  );
}

function Calendar({
  month,
  m,
  openDays,
  onOpen,
}: {
  month: string;
  m: ComputedMonth;
  openDays: string[];
  onOpen: (date: string) => void;
}) {
  const y = Number(month.slice(0, 4));
  const mo = Number(month.slice(5, 7));
  const total = new Date(y, mo, 0).getDate();
  const first = dowOf(`${month}-01`);
  const open = new Set(openDays);
  const cells: (string | null)[] = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: total }, (_, i) => `${month}-${pad2(i + 1)}`),
  ];

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted">
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 bg-teal align-middle" />
          학습
        </span>
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 bg-[var(--color-status-warning)] align-middle" />
          확인 필요
        </span>
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 border border-rule bg-stone align-middle" />
          결석(운영일)
        </span>
        <span>날짜를 누르면 그날 기록을 봅니다</span>
      </div>
      <div className="grid grid-cols-7 border-l border-t border-rule bg-white">
        {DOW.map((d, i) => (
          <div
            key={d}
            className={`border-b border-r border-rule py-1 text-center text-caption ${
              i === 0 ? "text-[var(--color-status-error)]" : i === 6 ? "text-navy" : "text-muted"
            }`}
          >
            {d}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={`e${i}`} className="min-h-14 border-b border-r border-rule bg-stone/40" />;
          const info = m.days[date];
          const dow = dowOf(date);
          const dayNum = Number(date.slice(8));
          if (!info) {
            return (
              <div key={date} className="min-h-14 border-b border-r border-rule p-1">
                <p className={`text-caption ${dow === 0 || dow === 6 ? "text-muted" : "text-ink"}`}>{dayNum}</p>
                {open.has(date) && <p className="mt-1 text-caption text-muted">결석</p>}
              </div>
            );
          }
          return (
            <button
              key={date}
              type="button"
              onClick={() => onOpen(date)}
              className={`min-h-14 border-b border-r border-rule p-1 text-left transition-colors duration-200 cursor-pointer ${
                info.provisional
                  ? "bg-[var(--color-status-warning-bg)] hover:bg-[var(--color-status-warning-border)]"
                  : "bg-teal/10 hover:bg-teal/25"
              }`}
              aria-label={`${dayNum}일 ${fmtHM(info.netSec)}`}
            >
              <p className="text-caption text-ink">
                {dayNum}
                {info.corrected && <span className="ml-1 text-[var(--color-status-success)]">✓</span>}
                {info.provisional && <span className="ml-1 text-[var(--color-status-warning)]">!</span>}
              </p>
              <p className="mt-1 text-caption font-medium tabular-nums text-navy">{fmtShort(info.netSec)}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ClassCompare({ m, ca }: { m: ComputedMonth; ca: ClassAverage | null }) {
  if (!ca || !ca.studentCount) return null;
  return (
    <div className="border border-rule bg-white p-4">
      <p className="text-body font-bold text-ink">
        같은 반과 비교 <span className="text-caption font-normal text-muted">(익명 · {ca.studentCount}명)</span>
      </p>
      <div className="mt-3 space-y-5">
        <CompareRow label="이번 달 순공부시간" mine={m.totalNetSec} avg={ca.totalNetSec} top={ca.top20TotalNetSec} />
        <CompareRow label="학습일 하루 평균" mine={m.dailyAvgSec} avg={ca.dailyAvgSec} top={ca.top20DailyAvgSec} />
      </div>
    </div>
  );
}

function CompareRow({ label, mine, avg, top }: { label: string; mine: number; avg: number; top?: number }) {
  const max = Math.max(mine, avg, top || 0, 1);
  const diff = mine - avg;
  const near = Math.abs(diff) < 60;
  const rows: [string, number, string][] = [
    ["나", mine, "bg-navy"],
    ["반평균", avg, "bg-muted"],
    ...(top ? [["상위 20%", top, "bg-teal"] as [string, number, string]] : []),
  ];
  return (
    <div>
      <p className="mb-1 text-caption text-muted">{label}</p>
      <div className="space-y-1">
        {rows.map(([name, val, color]) => (
          <div key={name} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-2">
            <span className="text-caption text-ink">{name}</span>
            <div className="h-3 bg-stone">
              <div className={`h-full ${color}`} style={{ width: `${(val / max) * 100}%` }} />
            </div>
            <span className="w-24 text-right text-caption tabular-nums text-ink">{fmtHM(val)}</span>
          </div>
        ))}
      </div>
      <p className="mt-1 text-caption text-ink">
        {near
          ? "반평균과 비슷해요"
          : `반평균보다 ${diff > 0 ? "▲" : "▼"} ${fmtHM(Math.abs(diff))} ${diff > 0 ? "많아요" : "적어요"}`}
      </p>
    </div>
  );
}
