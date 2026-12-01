/**
 * 학생-월 집계 + 반 평균 (보정 반영). 순수 함수.
 * studycore-dashboard/web/aggregate.js 이식 — 결과가 같아야 한다(scripts/report-parity 검증).
 * 규칙을 바꾸려면 대시보드 병행이 끝난 뒤에(학부모가 두 화면에서 다른 숫자를 보지 않게).
 */
import type {
  ClassAverage,
  ComputedDay,
  ComputedMonth,
  GetCorrection,
  ReportDataset,
  ReportStudent,
} from "../model";

function dowOf(d: string): number {
  return new Date(d + "T00:00:00").getDay();
}
function isWeekend(d: string): boolean {
  const w = dowOf(d);
  return w === 0 || w === 6;
}
function mean(a: number[]): number {
  return a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
}
/** 상위 frac 비율 학생들만의 평균 (내림차순 상위 N명, 최소 1명) */
function topMean(a: number[], frac: number): number {
  if (!a.length) return 0;
  const sorted = a.slice().sort((x, y) => y - x);
  return mean(sorted.slice(0, Math.max(1, Math.ceil(sorted.length * frac))));
}

export function computeMonth(
  student: Pick<ReportStudent, "key" | "name" | "months">,
  ym: string,
  dataset: Pick<ReportDataset, "openDays">,
  getCorr?: GetCorrection | null
): ComputedMonth | null {
  const raw = student.months[ym];
  if (!raw) return null;
  const days: Record<string, ComputedDay> = {};
  const dates = Object.keys(raw.days).sort();
  let totalNet = 0;
  let attendance = 0;
  let recognized = 0;
  let prov = 0;
  let provNet = 0;
  let corrected = 0;
  const wd: number[] = [];
  const we: number[] = [];
  let maxDay: { date: string | null; netSec: number } = { date: null, netSec: -1 };
  const skey = student.key || student.name;

  dates.forEach((date) => {
    const base = raw.days[date];
    const corr = getCorr ? getCorr(skey, date) : null;
    let day: ComputedDay;
    if (corr) {
      const gNet = base.goodNetSec != null ? base.goodNetSec : base.netSec;
      const gTot = base.goodTotalSec != null ? base.goodTotalSec : base.totalSec;
      const gExc = base.goodExcludedSec != null ? base.goodExcludedSec : base.excludedSec;
      const gOut = base.goodOutings != null ? base.goodOutings : base.outings;
      day = {
        netSec: gNet + corr.netSec,
        totalSec: gTot + corr.totalSec,
        excludedSec: gExc + corr.excludedSec,
        outings: gOut + corr.outings,
        firstIn: base.firstIn || corr.firstIn,
        lastOut: corr.lastOut || base.lastOut,
        attended: true,
        noCheckout: false,
        corrected: true,
        provisional: false,
        correction: corr,
        sessions: base.sessions,
      };
      corrected++;
    } else {
      day = {
        netSec: base.netSec,
        totalSec: base.totalSec,
        excludedSec: base.excludedSec,
        outings: base.outings,
        firstIn: base.firstIn,
        lastOut: base.lastOut,
        attended: true,
        noCheckout: base.noCheckout,
        corrected: false,
        provisional: !!base.noCheckout,
        sessions: base.sessions,
      };
      if (day.provisional) {
        prov++;
        provNet += day.netSec - (base.goodNetSec || 0);
      }
    }
    days[date] = day;
    attendance++;
    totalNet += day.netSec;
    if (day.netSec > 0) {
      recognized++;
      (isWeekend(date) ? we : wd).push(day.netSec);
      if (day.netSec > maxDay.netSec) maxDay = { date, netSec: day.netSec };
    }
  });

  return {
    totalNetSec: totalNet,
    attendanceDays: attendance,
    recognizedDays: recognized,
    provisionalDays: prov,
    provisionalNetSec: provNet,
    correctedDays: corrected,
    openDays: ((dataset.openDays || {})[ym] || []).length || raw.openDays,
    dailyAvgSec: recognized ? Math.round(totalNet / recognized) : 0,
    weekdayAvgSec: mean(wd),
    weekendAvgSec: mean(we),
    maxDay: maxDay.date ? { date: maxDay.date, netSec: maxDay.netSec } : null,
    className: raw.className,
    days,
  };
}

export function computeClassAverages(
  dataset: Pick<ReportDataset, "openDays" | "students">,
  getCorr?: GetCorrection | null
): Record<string, ClassAverage> {
  const byMonth: Record<
    string,
    { tot: number[]; att: number[]; daily: number[]; wd: number[]; we: number[] }
  > = {};
  dataset.students.forEach((s) => {
    Object.keys(s.months).forEach((ym) => {
      const m = computeMonth(s, ym, dataset, getCorr);
      if (m && m.recognizedDays > 0) {
        const b = (byMonth[ym] = byMonth[ym] || { tot: [], att: [], daily: [], wd: [], we: [] });
        b.tot.push(m.totalNetSec);
        b.att.push(m.attendanceDays);
        b.daily.push(m.dailyAvgSec);
        if (m.weekdayAvgSec) b.wd.push(m.weekdayAvgSec);
        if (m.weekendAvgSec) b.we.push(m.weekendAvgSec);
      }
    });
  });
  const out: Record<string, ClassAverage> = {};
  Object.keys(byMonth).forEach((ym) => {
    const b = byMonth[ym];
    out[ym] = {
      studentCount: b.tot.length,
      totalNetSec: mean(b.tot),
      attendanceDays: b.att.length
        ? Math.round((b.att.reduce((x, y) => x + y, 0) / b.att.length) * 10) / 10
        : 0,
      dailyAvgSec: mean(b.daily),
      weekdayAvgSec: mean(b.wd),
      weekendAvgSec: mean(b.we),
      top20Count: Math.max(1, Math.ceil(b.tot.length * 0.2)),
      top20TotalNetSec: topMean(b.tot, 0.2),
      top20DailyAvgSec: topMean(b.daily, 0.2),
    };
  });
  return out;
}
