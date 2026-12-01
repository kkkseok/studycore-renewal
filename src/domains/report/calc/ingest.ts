/**
 * 출결 엑셀(행 배열) → 리포트 데이터셋 + 월 병합. 순수 함수.
 * studycore-dashboard/web/ingest.js 이식 — 결과가 같아야 한다(scripts/report-parity 검증).
 *
 * 두 가지 엑셀 형식:
 * - 세션 집계(inout_raw): 이름·좌석번호·수업·날짜·입장·퇴장·총 학습 시간·순 학습 시간·외출횟수·제외 시간·사유
 * - 이벤트 로그(inout_log): 이름·휴대폰번호·입퇴실 가능 시간·상태·시간·입출입 사진
 *
 * 주의: 이벤트 로그의 시각은 실행 환경의 시간대로 해석한다(parseTS·bizdayOf).
 * 원장 브라우저(KST)에서 실행하는 전제다. 서버(UTC)에서 돌리면 영업일이 어긋난다.
 */
import type {
  BuildResult,
  Cell,
  ReportDataset,
  ReportDay,
  ReportMonth,
  ReportSession,
  ReportStudent,
  Row,
} from "../model";

export const INGEST_HEADERS = [
  "이름", "좌석번호", "수업", "날짜", "입장", "퇴장",
  "총 학습 시간", "순 학습 시간", "외출횟수", "제외 시간", "사유",
];
const AUTO: Record<string, 1> = { 자동퇴장: 1, 미복귀: 1 };

export const IN_EVENTS: Record<string, 1> = { 입장: 1, 재입장: 1 };
/** 자리 비움 = 제외('이동'도 제외) */
export const BREAK_EVENTS: Record<string, 1> = { 외출: 1, 이동: 1 };
export const CLOSE_EVENTS: Record<string, 1> = { 퇴장: 1, "퇴장(강제퇴장)": 1 };

function toSec(t: Cell): number | null {
  if (t === null || t === undefined || t === "-" || t === "") return null;
  const p = String(t).split(":");
  if (p.length !== 3) return null;
  const h = +p[0];
  const m = +p[1];
  const s = +p[2];
  if (isNaN(h) || isNaN(m) || isNaN(s)) return null;
  return h * 3600 + m * 60 + s;
}
function toInt(v: Cell): number {
  if (v === null || v === undefined || v === "-" || v === "") return 0;
  const n = parseInt(String(v), 10);
  return isNaN(n) ? 0 : n;
}
function timeSortKey(hms: Cell): number {
  let sec = toSec(hms);
  if (sec === null) return 1e9;
  if (sec < 5 * 3600) sec += 24 * 3600;
  return sec;
}
function monthOf(d: Cell): string {
  return String(d).slice(0, 7);
}
/** 퇴장 - 입장 (초). 새벽 퇴장은 자정 넘김 보정. 못 구하면 null */
function secDiff(inT: Cell, outT: Cell): number | null {
  const a = toSec(inT);
  let b = toSec(outT);
  if (a === null || b === null) return null;
  if (b < a) b += 24 * 3600;
  return b - a;
}

export function crc32(str: string): number {
  const bytes = new TextEncoder().encode(str);
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pad2(n: number): string {
  return (n < 10 ? "0" : "") + n;
}
function digitsOnly(v: Cell): string {
  return v == null ? "" : String(v).replace(/\D/g, "");
}

/** 이벤트 '시간' 파싱: "YYYY-MM-DD HH:MM:SS" 문자열 / Date / Excel serial */
export function parseTS(v: Cell): Date | null {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    // Excel serial → 로컬 Date 보정
    const base = new Date(Math.round((v - 25569) * 86400 * 1000));
    return new Date(base.getTime() + base.getTimezoneOffset() * 60000);
  }
  const m = String(v)
    .trim()
    .match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2}):(\d{1,2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}
/** 새벽 5시 이전 이벤트는 전날 영업일로 귀속(자정 넘긴 공부) */
function bizdayOf(dt: Date): string {
  const d = new Date(dt.getTime());
  if (dt.getHours() < 5) d.setDate(d.getDate() - 1);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
function hmsOf(dt: Date | null): string | null {
  return dt ? pad2(dt.getHours()) + ":" + pad2(dt.getMinutes()) + ":" + pad2(dt.getSeconds()) : null;
}
function classNameOf(m: string): string {
  return +m.slice(0, 4) + "년 " + +m.slice(5, 7) + "월 정규";
}

/** 헤더로 이벤트 로그 형식인지 판별 (2열=휴대폰번호 또는 4열=상태) */
export function isEventLog(rows: Row[]): boolean {
  const h = (rows && rows[0]) || [];
  const norm = (x: Cell) => (x == null ? "" : String(x)).replace(/\s+/g, "");
  return norm(h[1]) === "휴대폰번호" || norm(h[3]) === "상태";
}

/** 헤더 검증: 첫 행이 기대 컬럼인지 (앞 11열) */
export function validateIngestHeader(rows: Row[]): { ok: true } | { ok: false; error: string } {
  if (!rows || rows.length < 2) return { ok: false, error: "데이터 행이 없습니다." };
  if (isEventLog(rows)) return { ok: true };
  const h = rows[0] || [];
  for (let i = 0; i < INGEST_HEADERS.length; i++) {
    const got = (h[i] == null ? "" : String(h[i])).replace(/\s+/g, "");
    const want = INGEST_HEADERS[i].replace(/\s+/g, "");
    if (got !== want) {
      return {
        ok: false,
        error:
          "컬럼이 예상과 다릅니다. " + (i + 1) + "번째 열이 \"" + INGEST_HEADERS[i] +
          "\" 여야 하는데 \"" + (h[i] || "") + "\" 입니다.",
      };
    }
  }
  return { ok: true };
}

interface RawRow {
  name: string;
  seat: Cell;
  cls: Cell;
  date: string;
  in: Cell;
  out: Cell;
  total: number | null;
  net: number | null;
  outings: number;
  excluded: number | null;
  reason: Cell;
}

const isNoSeat = (v: Cell) => v === "-" || v == null;

/**
 * 행 배열(헤더 포함) → 데이터셋 (전화번호 미할당).
 * 이벤트 로그면 buildFromEvents로, 아니면 세션 집계 경로.
 */
export function buildFromRows(rows: Row[]): BuildResult {
  if (isEventLog(rows)) return buildFromEvents(rows);
  const v = validateIngestHeader(rows);
  if (!v.ok) return v;

  const data: RawRow[] = rows
    .slice(1)
    .filter((r) => r && r[0] != null && r[0] !== "")
    .map((r) => ({
      name: String(r[0]).trim(),
      seat: r[1],
      cls: r[2],
      date: String(r[3]),
      in: r[4],
      out: r[5],
      total: toSec(r[6]),
      net: toSec(r[7]),
      outings: toInt(r[8]),
      excluded: toSec(r[9]),
      reason: r[10],
    }));
  if (!data.length) return { ok: false, error: "유효한 데이터 행이 없습니다." };

  // 월별 개원일
  const openDays: Record<string, Record<string, 1>> = {};
  data.forEach((r) => {
    const m = monthOf(r.date);
    (openDays[m] = openDays[m] || {})[r.date] = 1;
  });

  // 같은 달 동명이인: (월, 이름)별 좌석이 2개 이상이면 이름+좌석으로 분리
  const seatsPerNM: Record<string, Record<string, 1>> = {};
  data.forEach((r) => {
    if (isNoSeat(r.seat)) return;
    const nm = monthOf(r.date) + "|" + r.name;
    (seatsPerNM[nm] = seatsPerNM[nm] || {})[String(r.seat)] = 1;
  });
  const isAmbiguous = (date: string, name: string) => {
    const s = seatsPerNM[monthOf(date) + "|" + name];
    return !!s && Object.keys(s).length > 1;
  };
  const keyOf = (r: RawRow) =>
    isAmbiguous(r.date, r.name) ? r.name + "#" + (isNoSeat(r.seat) ? "?" : r.seat) : r.name;

  // key → 월 → 날짜 → 행
  const tree: Record<string, Record<string, Record<string, RawRow[]>>> = {};
  const nameOf: Record<string, string> = {};
  const seatOf: Record<string, string | number> = {};
  const clsOf: Record<string, Cell> = {};
  data.forEach((r) => {
    const m = monthOf(r.date);
    const key = keyOf(r);
    const byMonth = (tree[key] = tree[key] || {});
    const byDate = (byMonth[m] = byMonth[m] || {});
    (byDate[r.date] = byDate[r.date] || []).push(r);
    nameOf[key] = r.name;
    if (!isNoSeat(r.seat)) seatOf[key] = r.seat as string | number;
    const ck = key + "|" + m;
    if (!(ck in clsOf)) clsOf[ck] = r.cls;
  });

  const students: ReportStudent[] = [];
  Object.keys(tree)
    .sort((a, b) => a.localeCompare(b, "ko"))
    .forEach((key) => {
      const monthsOut: Record<string, ReportMonth> = {};
      Object.keys(tree[key]).forEach((m) => {
        const daysIn = tree[key][m];
        const dayOut: Record<string, ReportDay> = {};
        Object.keys(daysIn)
          .sort()
          .forEach((date) => {
            const sessRows = daysIn[date].slice().sort((a, b) => timeSortKey(a.in) - timeSortKey(b.in));
            // 1) 원시 세션 (정상은 클램프, 자동퇴장은 잠정으로 표시)
            const base: ReportSession[] = sessRows.map((sr) => {
              const provisional = sr.net === null; // 자동퇴장 등 시간 미산출
              let netv: number;
              let totv: number;
              let excv: number;
              let outv: number;
              if (provisional) {
                netv = 0; totv = 0; excv = 0; outv = 0; // 병합 후 체류로 산정
              } else {
                netv = sr.net || 0;
                totv = sr.total || 0;
                excv = sr.excluded || 0;
                outv = sr.outings;
                if (netv > totv) { netv = totv; excv = 0; } // 손상 행(순공부>체류) 클램프
              }
              return {
                in: isNoSeat(sr.in) ? null : (sr.in as string),
                out: isNoSeat(sr.out) ? null : (sr.out as string),
                totalSec: totv,
                netSec: netv,
                excludedSec: excv,
                outings: outv,
                reason: sr.reason,
                provisional,
                seat: isNoSeat(sr.seat) ? null : (sr.seat as string | number),
              };
            });

            // 2) 강제퇴장(00:55) 분할 병합: 첫 자동퇴장 입장 ~ 그날 최종 퇴장을 한 체류로
            let fi = -1;
            for (let bi = 0; bi < base.length; bi++) if (base[bi].provisional) { fi = bi; break; }
            let sessions: ReportSession[];
            if (fi >= 0) {
              const inT = base[fi].in;
              let lastOut: string | null = null;
              let lastKey = -1;
              for (let t = fi; t < base.length; t++) {
                if (base[t].out) {
                  const k = timeSortKey(base[t].out);
                  if (k > lastKey) { lastKey = k; lastOut = base[t].out; }
                }
              }
              const span = secDiff(inT, lastOut) || 0; // 체류 = 입장~최종퇴장
              const merged: ReportSession = {
                in: inT, out: lastOut, totalSec: span, netSec: span, excludedSec: 0, outings: 0,
                reason: base[fi].reason, provisional: true, seat: base[fi].seat,
              };
              sessions = base.slice(0, fi).concat([merged]);
            } else {
              sessions = base;
            }

            // 3) 일자 집계
            let dayNet = 0, dayTot = 0, dayExc = 0, dayOut2 = 0;
            let goodNet = 0, goodTot = 0, goodExc = 0, goodOut = 0;
            let noCheckout = false;
            sessions.forEach((s) => {
              dayNet += s.netSec; dayTot += s.totalSec; dayExc += s.excludedSec; dayOut2 += s.outings;
              if (s.provisional) noCheckout = true;
              else { goodNet += s.netSec; goodTot += s.totalSec; goodExc += s.excludedSec; goodOut += s.outings; }
            });
            let firstIn: string | null = null;
            let lastOut2: string | null = null;
            for (let i = 0; i < sessions.length; i++) if (sessions[i].in) { firstIn = sessions[i].in; break; }
            for (let j = sessions.length - 1; j >= 0; j--) if (sessions[j].out) { lastOut2 = sessions[j].out; break; }
            dayOut[date] = {
              netSec: dayNet, totalSec: dayTot, excludedSec: dayExc, outings: dayOut2,
              goodNetSec: goodNet, goodTotalSec: goodTot, goodExcludedSec: goodExc, goodOutings: goodOut,
              firstIn, lastOut: lastOut2, attended: true, noCheckout, sessions,
            };
          });
        monthsOut[m] = {
          className: (clsOf[key + "|" + m] as string) || "",
          openDays: Object.keys(openDays[m]).length,
          days: dayOut,
        };
      });
      students.push({
        key,
        name: nameOf[key],
        seat: seatOf[key] != null ? seatOf[key] : null,
        months: monthsOut,
      });
    });

  const openDaysArr: Record<string, string[]> = {};
  Object.keys(openDays).forEach((m) => { openDaysArr[m] = Object.keys(openDays[m]).sort(); });

  return {
    ok: true,
    dataset: {
      months: Object.keys(openDays).sort(),
      openDays: openDaysArr,
      classAverages: {},
      students,
    },
    summary: {
      months: Object.keys(openDays).sort(),
      rowCount: data.length,
      studentCount: students.length,
      autoCount: data.filter((r) => AUTO[String(r.reason)]).length,
    },
  };
}

interface LogEvent {
  name: string;
  phone: string;
  st: Cell;
  t: Date;
}
interface EventSession {
  in: Date;
  out: Date | null;
  netSec: number;
  excludedSec: number;
  outings: number;
  forced: boolean;
  provisional: boolean;
}

/**
 * 이벤트 로그 하루 → 일자 집계.
 * 입장/재입장 → 공부 시작, 외출/이동 → 제외 시작+공부 종료, 퇴장/강제퇴장 → 종료.
 */
function buildDayFromEvents(evs: LogEvent[]): ReportDay {
  const sessions: EventSession[] = [];
  let cur: EventSession | null = null;
  let openStudy: Date | null = null;
  let openBreak: Date | null = null;
  const newS = (t: Date): EventSession => ({
    in: t, out: null, netSec: 0, excludedSec: 0, outings: 0, forced: false, provisional: false,
  });
  evs.forEach((e) => {
    const t = e.t;
    const st = String(e.st);
    if (IN_EVENTS[st]) {
      if (cur && openBreak) cur.excludedSec += (t.getTime() - openBreak.getTime()) / 1000;
      openBreak = null;
      if (!cur) cur = newS(t);
      openStudy = t;
    } else if (BREAK_EVENTS[st]) {
      if (!cur) cur = newS(t);
      if (openStudy) { cur.netSec += (t.getTime() - openStudy.getTime()) / 1000; openStudy = null; }
      openBreak = t;
      cur.outings++;
    } else if (CLOSE_EVENTS[st]) {
      if (!cur) cur = newS(t);
      if (openStudy) { cur.netSec += (t.getTime() - openStudy.getTime()) / 1000; openStudy = null; }
      if (openBreak) { cur.excludedSec += (t.getTime() - openBreak.getTime()) / 1000; openBreak = null; }
      cur.out = t;
      if (st === "퇴장(강제퇴장)") cur.forced = true;
      sessions.push(cur);
      cur = null;
    }
  });
  // 닫는 퇴장 없음 (미완결: 주로 추출 시점 잘림)
  if (cur) { (cur as EventSession).provisional = true; sessions.push(cur); }

  const outS: ReportSession[] = [];
  let dNet = 0, dTot = 0, dExc = 0, dOut = 0;
  let gNet = 0, gTot = 0, gExc = 0, gOut = 0;
  let noCheckout = false;
  sessions.forEach((s) => {
    const net = Math.round(s.netSec);
    const exc = Math.round(s.excludedSec);
    const tot = net + exc;
    const prov = s.provisional;
    outS.push({
      in: hmsOf(s.in), out: hmsOf(s.out), totalSec: tot, netSec: net, excludedSec: exc,
      outings: s.outings, reason: s.forced ? "강제퇴장" : prov ? "미복귀" : "학습시간 인정 완료",
      provisional: prov, seat: null,
    });
    dNet += net; dTot += tot; dExc += exc; dOut += s.outings;
    if (prov) noCheckout = true;
    else { gNet += net; gTot += tot; gExc += exc; gOut += s.outings; }
  });
  let firstIn: string | null = null;
  let lastOut: string | null = null;
  for (let i = 0; i < outS.length; i++) if (outS[i].in) { firstIn = outS[i].in; break; }
  for (let j = outS.length - 1; j >= 0; j--) if (outS[j].out) { lastOut = outS[j].out; break; }
  return {
    netSec: dNet, totalSec: dTot, excludedSec: dExc, outings: dOut,
    goodNetSec: gNet, goodTotalSec: gTot, goodExcludedSec: gExc, goodOutings: gOut,
    firstIn, lastOut, attended: true, noCheckout, sessions: outS,
  };
}

function buildFromEvents(rows: Row[]): BuildResult {
  const evs: LogEvent[] = rows
    .slice(1)
    .filter((r) => r && r[0] != null && r[0] !== "")
    .map((r) => ({ name: String(r[0]).trim(), phone: digitsOnly(r[1]), st: r[3], t: parseTS(r[4]) }))
    .filter((e): e is LogEvent => e.t !== null);
  if (!evs.length) return { ok: false, error: "유효한 이벤트 행이 없습니다. ('시간' 열 형식을 확인하세요)" };

  const blocks: Record<string, LogEvent[]> = {};
  const openDays: Record<string, Record<string, 1>> = {};
  const phoneOf: Record<string, string> = {};
  evs.forEach((e) => {
    const bd = bizdayOf(e.t);
    const m = bd.slice(0, 7);
    const k = e.name + "\t" + bd;
    (blocks[k] = blocks[k] || []).push(e);
    (openDays[m] = openDays[m] || {})[bd] = 1;
    if (!(e.name in phoneOf)) phoneOf[e.name] = e.phone;
  });

  const tree: Record<string, Record<string, Record<string, ReportDay>>> = {};
  let provDays = 0;
  Object.keys(blocks).forEach((k) => {
    const arr = blocks[k].slice().sort((a, b) => a.t.getTime() - b.t.getTime());
    const sep = k.indexOf("\t");
    const name = k.slice(0, sep);
    const bd = k.slice(sep + 1);
    const m = bd.slice(0, 7);
    const day = buildDayFromEvents(arr);
    if (day.noCheckout) provDays++;
    const byMonth = (tree[name] = tree[name] || {});
    (byMonth[m] = byMonth[m] || {})[bd] = day;
  });

  const students: ReportStudent[] = [];
  Object.keys(tree)
    .sort((a, b) => a.localeCompare(b, "ko"))
    .forEach((name) => {
      const monthsOut: Record<string, ReportMonth> = {};
      Object.keys(tree[name]).forEach((m) => {
        monthsOut[m] = { className: classNameOf(m), openDays: Object.keys(openDays[m]).length, days: tree[name][m] };
      });
      const ph = phoneOf[name] || "";
      const l4 = ph.length >= 4 ? ph.slice(-4) : null;
      const s: ReportStudent = { key: name, name, seat: null, months: monthsOut };
      // 로그의 실제 번호 → crc32 데모로 덮어쓰지 않음
      if (l4) { s.phoneLast4 = l4; s.loginPhones = [l4]; }
      students.push(s);
    });

  const openDaysArr: Record<string, string[]> = {};
  Object.keys(openDays).forEach((m) => { openDaysArr[m] = Object.keys(openDays[m]).sort(); });
  const months = Object.keys(openDays).sort();
  return {
    ok: true,
    dataset: { months, openDays: openDaysArr, classAverages: {}, students },
    summary: { months, rowCount: evs.length, studentCount: students.length, autoCount: provDays },
  };
}

/** 명부 전화(loginPhones)가 부여된 학생인지 — 그러면 crc32 데모번호로 덮어쓰지 않음 */
function hasRosterPhone(s: ReportStudent): boolean {
  return !!((s.phoneFromRoster && s.phoneLast4) || (s.loginPhones && s.loginPhones.length));
}

/**
 * key 기준 결정적 전화 뒷4 할당 (대시보드 로그인 호환용, 병행 기간에만 의미가 있다).
 * 명부에서 실제 전화를 받은 학생은 그대로 고정.
 */
export function assignPhones(students: ReportStudent[]): void {
  const used: Record<string, 1> = {};
  students.forEach((s) => {
    if (!hasRosterPhone(s)) return;
    if (!s.phoneLast4 && s.loginPhones && s.loginPhones.length) s.phoneLast4 = s.loginPhones[0];
    if (s.phoneLast4) used[s.phoneLast4] = 1;
  });
  students
    .slice()
    .sort((a, b) => (a.key || a.name).localeCompare(b.key || b.name, "ko"))
    .forEach((s) => {
      if (hasRosterPhone(s)) return;
      const base = crc32(s.key || s.name) % 10000;
      let n = base;
      let cand = "";
      for (let i = 0; i < 10000; i++) {
        cand = ("0000" + n).slice(-4);
        if (!used[cand]) { used[cand] = 1; break; }
        n = (n + 1) % 10000;
      }
      s.phoneLast4 = cand;
    });
}

/** 기존 데이터셋 + 새 데이터셋 병합 (월 단위, key 기준). base를 바꾼다 */
export function mergeDatasets(base: ReportDataset | null, incoming: ReportDataset): ReportDataset {
  const out: ReportDataset = base || { months: [], openDays: {}, classAverages: {}, students: [] };
  const byKey: Record<string, ReportStudent> = {};
  out.students.forEach((s) => { byKey[s.key || s.name] = s; });
  incoming.students.forEach((ns) => {
    const k = ns.key || ns.name;
    let es = byKey[k];
    if (!es) {
      es = { key: k, name: ns.name, seat: ns.seat, months: {} };
      out.students.push(es);
      byKey[k] = es;
    }
    if (ns.seat != null) es.seat = ns.seat;
    if (!es.key) es.key = k;
    Object.keys(ns.months).forEach((m) => { es.months[m] = ns.months[m]; });
  });
  const monthsSet: Record<string, 1> = {};
  out.students.forEach((s) => { Object.keys(s.months).forEach((m) => { monthsSet[m] = 1; }); });
  out.months = Object.keys(monthsSet).sort();
  out.openDays = out.openDays || {};
  Object.keys(incoming.openDays).forEach((m) => { out.openDays[m] = incoming.openDays[m]; });
  assignPhones(out.students);
  return out;
}
