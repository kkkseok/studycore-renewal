"use client";

import { useMemo, useState, type ReactNode } from "react";
import { computeMonth } from "@/domains/report/calc/aggregate";
import type { ComputedMonth, ReportViewData } from "@/domains/report/model";
import { DOW, dowOf, fmtHM, pad2 } from "./format";

/**
 * 리포트 그래프·요약 (Phase 15 단계 3-5, 대시보드 app.js 이식)
 * - YearBars: 그 해 1~12월 학습량 (월 합계 ↔ 하루 평균)       ← yearBarsBlock
 * - MonthInsights: 이번 달 한눈에 보기 (문장)                   ← monthlyInsightsBlock
 * - DailyFlow: 일별 학습 흐름 + 하루 평균 점선                   ← svgBarsDaily
 * - DowPattern: 요일별 평균 (공부한 날 기준)                     ← svgDowPattern
 * - EntryHours: 주로 입실한 시간대 (첫 입실, 06~23시)            ← entryHourBlock
 * 숫자는 computeMonth 결과를 모아 보여 주기만 한다(집계 규칙 없음 → 대시보드와 같은 값).
 * 모양은 관리 화면의 월별 그래프와 같게: 한 색 막대, 강조 하나, 정확한 값은 마우스 올림·키보드 포커스로 제목 줄에. 막대 끝 각짐(radius 0).
 */

/** 그래프 틀: 제목 + 오른쪽(값 표시·버튼) + 본문 */
function ChartFrame({
  title,
  sub,
  right,
  children,
  note,
}: {
  title: string;
  sub?: string;
  right?: ReactNode;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="border border-rule bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-body font-bold text-ink">
          {title} {sub && <span className="text-caption font-normal text-muted">{sub}</span>}
        </p>
        {right}
      </div>
      {children}
      {note && <p className="mt-2 text-caption text-muted">{note}</p>}
    </div>
  );
}

/** 마우스 올림·포커스 값 표시 줄 */
function HoverLine({ text, hint }: { text: string | null; hint: string }) {
  return (
    <p className="mb-1 min-h-5 text-caption tabular-nums text-muted" aria-live="polite">
      {text ?? hint}
    </p>
  );
}

/** 포커스·마우스 올림을 한 막대 칸에 */
function barHandlers(key: string, set: (k: string | null) => void) {
  return {
    tabIndex: 0,
    onMouseEnter: () => set(key),
    onMouseLeave: () => set(null),
    onFocus: () => set(key),
    onBlur: () => set(null),
  };
}

// ── 연도별 월 학습량 ─────────────────────────────────────────────────────────

export function YearBars({
  data,
  month,
  onPick,
}: {
  data: ReportViewData;
  month: string;
  onPick: (ym: string) => void;
}) {
  const [metric, setMetric] = useState<"total" | "daily">("total");
  const [hover, setHover] = useState<string | null>(null);
  const year = month.slice(0, 4);

  const months = useMemo(() => {
    const getCorr = (_k: string, date: string) => data.corrections[date] ?? null;
    const ds = { openDays: data.openDays };
    return Array.from({ length: 12 }, (_, i) => {
      const ym = `${year}-${pad2(i + 1)}`;
      const m = data.student.months[ym] ? computeMonth(data.student, ym, ds, getCorr) : null;
      return { ym, m };
    });
  }, [data, year]);

  const val = (m: ComputedMonth | null) => (m ? (metric === "total" ? m.totalNetSec : m.dailyAvgSec) : 0);
  const max = Math.max(...months.map((x) => val(x.m)), 1);
  const hovered = hover ? months.find((x) => x.ym === hover) : null;

  return (
    <ChartFrame
      title={`${year}년 월별 학습량`}
      sub={metric === "total" ? "월 합계" : "공부한 날 하루 평균"}
      right={
        <div role="group" aria-label="지표" className="flex">
          {(
            [
              ["total", "월 합계"],
              ["daily", "하루 평균"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={metric === k}
              onClick={() => setMetric(k)}
              className={`-ml-px border px-2.5 py-1 text-caption first:ml-0 transition-colors duration-200 cursor-pointer ${
                metric === k ? "relative z-10 border-navy bg-navy text-white" : "border-rule bg-white text-ink hover:bg-stone"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <HoverLine
        text={
          hovered
            ? `${Number(hovered.ym.slice(5))}월 · ${hovered.m ? fmtHM(val(hovered.m)) : "기록 없음"}`
            : null
        }
        hint="막대를 누르면 그 달 리포트로 이동합니다"
      />
      <div className="flex items-end gap-1 border-b border-rule" style={{ height: 96 }}>
        {months.map(({ ym, m }) => {
          const cur = ym === month;
          const on = cur || hover === ym;
          return (
            <button
              key={ym}
              type="button"
              disabled={!m}
              onClick={() => m && onPick(ym)}
              aria-label={`${Number(ym.slice(5))}월 ${m ? fmtHM(val(m)) : "기록 없음"}`}
              aria-current={cur ? "true" : undefined}
              {...barHandlers(ym, setHover)}
              className="flex h-full flex-1 flex-col items-center justify-end outline-none focus-visible:bg-stone cursor-pointer disabled:cursor-default"
            >
              {cur && m && <span className="text-caption font-bold tabular-nums text-ink">{fmtHM(val(m))}</span>}
              <span
                className={`mt-0.5 w-3/5 max-w-8 transition-colors duration-200 ${on ? "bg-navy" : "bg-teal-dark"}`}
                style={{ height: m ? `${Math.max(3, (val(m) / max) * 64)}px` : 0 }}
              />
            </button>
          );
        })}
      </div>
      <div className="flex gap-1 pt-1" aria-hidden>
        {months.map(({ ym }) => (
          <span
            key={ym}
            className={`flex-1 text-center text-caption ${ym === month ? "font-bold text-ink" : "text-muted"}`}
          >
            {Number(ym.slice(5))}
          </span>
        ))}
      </div>
    </ChartFrame>
  );
}

// ── 이번 달 한눈에 보기 ─────────────────────────────────────────────────────

/** 공부한 날(순공부 > 0)의 요일별 합·일수 — 대시보드와 같은 기준 */
function dowStats(m: ComputedMonth) {
  const sum = [0, 0, 0, 0, 0, 0, 0];
  const cnt = [0, 0, 0, 0, 0, 0, 0];
  Object.keys(m.days).forEach((d) => {
    const net = m.days[d].netSec;
    if (net > 0) {
      const w = dowOf(d);
      sum[w] += net;
      cnt[w] += 1;
    }
  });
  return sum.map((s, i) => (cnt[i] ? s / cnt[i] : 0));
}

export function MonthInsights({ m }: { m: ComputedMonth }) {
  const items: ReactNode[] = [];
  const avg = dowStats(m);
  let best = -1;
  avg.forEach((a, i) => {
    if (a > 0 && (best < 0 || a > avg[best])) best = i;
  });
  if (best >= 0)
    items.push(
      <>
        공부 시간이 가장 긴 요일은 <b>{DOW[best]}요일</b>, 평균 <b>{fmtHM(avg[best])}</b>입니다.
      </>
    );
  if (m.weekdayAvgSec && m.weekendAvgSec)
    items.push(
      m.weekdayAvgSec >= m.weekendAvgSec ? (
        <>
          평일 하루 평균(<b>{fmtHM(m.weekdayAvgSec)}</b>)이 주말(<b>{fmtHM(m.weekendAvgSec)}</b>)보다 깁니다.
        </>
      ) : (
        <>
          주말 하루 평균(<b>{fmtHM(m.weekendAvgSec)}</b>)이 평일(<b>{fmtHM(m.weekdayAvgSec)}</b>)보다 깁니다.
        </>
      )
    );
  const absent = Math.max(0, m.openDays - m.attendanceDays);
  items.push(
    absent > 0 ? (
      <>
        운영일 <b>{m.openDays}일</b> 중 <b>{m.attendanceDays}일</b> 출석했고, <b>{absent}일</b>은 기록이 없습니다.
      </>
    ) : (
      <>
        운영일 <b>{m.openDays}일</b> 모두 출석했습니다.
      </>
    )
  );
  const shortDays = Object.values(m.days).filter((d) => d.netSec > 0 && d.netSec < 3600 && !d.provisional).length;
  if (shortDays > 0)
    items.push(
      <>
        공부한 날 중 <b>{shortDays}일</b>은 1시간이 안 됩니다.
      </>
    );
  if (m.correctedDays > 0)
    items.push(
      <>
        퇴실 기록이 없던 <b>{m.correctedDays}일</b>은 입·외출 기록으로 다시 계산했습니다.
      </>
    );
  if (m.maxDay)
    items.push(
      <>
        가장 오래 공부한 날은{" "}
        <b>
          {Number(m.maxDay.date.slice(5, 7))}월 {Number(m.maxDay.date.slice(8))}일
        </b>
        , <b>{fmtHM(m.maxDay.netSec)}</b>입니다.
      </>
    );

  return (
    <div className="border border-rule bg-white p-4">
      <p className="mb-2 text-body font-bold text-ink">이번 달 한눈에 보기</p>
      <ul className="space-y-1.5">
        {items.map((it, i) => (
          <li key={i} className="flex gap-2 break-keep text-body leading-ui text-ink [&_b]:font-bold">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-teal-dark" aria-hidden />
            <span>{it}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── 일별 학습 흐름 ──────────────────────────────────────────────────────────

export function DailyFlow({ m, month, openDays }: { m: ComputedMonth; month: string; openDays: string[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const days = openDays.length ? openDays : Object.keys(m.days).sort();
  const max = Math.max(...days.map((d) => m.days[d]?.netSec ?? 0), 1);
  const peak = m.maxDay?.date ?? null;
  const H = 88;
  const label = (d: string) => `${Number(d.slice(8))}일(${DOW[dowOf(d)]})`;
  const h = hover ? m.days[hover] : undefined;

  return (
    <ChartFrame
      title="일별 학습 흐름"
      sub={`${Number(month.slice(5))}월 운영일 ${days.length}일`}
      note={
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          <Swatch cls="bg-teal-dark" label="공부한 날" />
          <Swatch cls="bg-navy" label="가장 오래 공부한 날" />
          <Swatch cls="bg-[var(--color-status-warning)]" label="확인 필요" />
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-4 border-t border-dashed border-ink" aria-hidden />
            하루 평균
          </span>
        </span>
      }
    >
      <HoverLine
        text={
          hover
            ? `${label(hover)} · ${h ? `${fmtHM(h.netSec)}${h.provisional ? " (확인 필요)" : ""}` : "결석"}`
            : null
        }
        hint="막대에 마우스를 올리면 그날 시간이 보입니다"
      />
      <div className="relative flex items-end gap-px border-b border-rule" style={{ height: H }}>
        {m.dailyAvgSec > 0 && (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink"
            style={{ bottom: `${(m.dailyAvgSec / max) * (H - 8)}px` }}
            aria-hidden
          />
        )}
        {days.map((d) => {
          const info = m.days[d];
          const net = info?.netSec ?? 0;
          const color = info?.provisional
            ? "bg-[var(--color-status-warning)]"
            : d === peak || hover === d
              ? "bg-navy"
              : "bg-teal-dark";
          return (
            <div
              key={d}
              role="img"
              aria-label={`${label(d)} ${info ? fmtHM(net) : "결석"}`}
              {...barHandlers(d, setHover)}
              className="flex h-full flex-1 flex-col justify-end outline-none focus-visible:bg-stone"
            >
              <div
                className={`w-full transition-colors duration-200 ${color}`}
                style={{ height: info ? `${Math.max(info.provisional && !net ? 3 : 2, (net / max) * (H - 8))}px` : 0 }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-px pt-1" aria-hidden>
        {days.map((d) => {
          const n = Number(d.slice(8));
          return (
            <span key={d} className="flex-1 text-center text-caption text-muted">
              {n === 1 || n % 5 === 0 ? n : ""}
            </span>
          );
        })}
      </div>
    </ChartFrame>
  );
}

function Swatch({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-block h-3 w-3 ${cls}`} aria-hidden />
      {label}
    </span>
  );
}

// ── 요일별 평균 ─────────────────────────────────────────────────────────────

export function DowPattern({ m }: { m: ComputedMonth }) {
  const avg = dowStats(m);
  const max = Math.max(...avg, 1);
  let best = -1;
  avg.forEach((a, i) => {
    if (a > 0 && (best < 0 || a > avg[best])) best = i;
  });
  return (
    <ChartFrame title="요일별 평균" sub="공부한 날 기준">
      <div className="grid grid-cols-7 gap-1">
        {avg.map((a, i) => (
          <div key={i} className="flex flex-col items-center" role="img" aria-label={`${DOW[i]}요일 ${a ? fmtHM(a) : "기록 없음"}`}>
            <div className="flex h-20 w-full items-end justify-center border-b border-rule">
              <div
                className={`w-3/5 max-w-10 ${i === best ? "bg-navy" : "bg-teal-dark"}`}
                style={{ height: a ? `${Math.max(3, (a / max) * 76)}px` : 0 }}
              />
            </div>
            <span className={`mt-1 text-caption ${i === 0 ? "text-[var(--color-status-error)]" : "text-muted"}`}>{DOW[i]}</span>
            <span className={`text-center text-caption leading-ui tabular-nums ${i === best ? "font-bold text-ink" : "text-ink"}`}>
              {a ? fmtHM(a) : "-"}
            </span>
          </div>
        ))}
      </div>
    </ChartFrame>
  );
}

// ── 주로 입실한 시간대 ──────────────────────────────────────────────────────

const HOUR_START = 6;
const HOUR_END = 23;

export function EntryHours({ m }: { m: ComputedMonth }) {
  const [hover, setHover] = useState<string | null>(null);
  const counts = new Array(24).fill(0) as number[];
  Object.values(m.days).forEach((d) => {
    if (d.firstIn) counts[Number(d.firstIn.split(":")[0])] += 1;
  });
  const max = Math.max(...counts, 1);
  const peak = counts.indexOf(Math.max(...counts));
  const hours = Array.from({ length: HOUR_END - HOUR_START + 1 }, (_, i) => HOUR_START + i);
  const outside = counts.reduce((s, c, h) => (h < HOUR_START || h > HOUR_END ? s + c : s), 0);

  return (
    <ChartFrame
      title="주로 입실한 시간대"
      sub="그날 첫 입실 · 일수"
      note={
        counts[peak] > 0 ? (
          <>
            가장 자주 입실한 시간: <span className="font-bold text-ink">{peak}시 무렵</span> ({counts[peak]}일)
            {outside > 0 && ` · 6시 전·24시 이후 입실 ${outside}일은 그래프에서 뺐습니다`}
          </>
        ) : undefined
      }
    >
      <HoverLine text={hover ? `${hover}시대 입실 ${counts[Number(hover)]}일` : null} hint="막대에 마우스를 올리면 일수가 보입니다" />
      <div className="flex items-end gap-px border-b border-rule" style={{ height: 80 }}>
        {hours.map((h) => (
          <div
            key={h}
            role="img"
            aria-label={`${h}시대 입실 ${counts[h]}일`}
            {...barHandlers(String(h), setHover)}
            className="flex h-full flex-1 flex-col items-center justify-end outline-none focus-visible:bg-stone"
          >
            {counts[h] > 0 && (
              <span className={`text-caption tabular-nums ${h === peak ? "font-bold text-ink" : "text-muted"}`}>{counts[h]}</span>
            )}
            <div
              className={`w-4/5 transition-colors duration-200 ${h === peak || hover === String(h) ? "bg-navy" : "bg-teal-dark"}`}
              style={{ height: counts[h] ? `${Math.max(3, (counts[h] / max) * 56)}px` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-px pt-1" aria-hidden>
        {hours.map((h) => (
          <span key={h} className="flex-1 text-center text-caption text-muted">
            {h % 3 === 0 ? h : ""}
          </span>
        ))}
      </div>
    </ChartFrame>
  );
}
