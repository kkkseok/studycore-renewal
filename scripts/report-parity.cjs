/**
 * 리포트 집계 이식 동일성 검증 (Phase 15 단계 1)
 *
 * studycore-dashboard의 원본 JS와 src/domains/report/calc/*.ts 이식본에 같은 입력을 넣고
 * 결과(JSON)가 완전히 같은지 비교한다. 학생 정보는 출력하지 않는다(차이 개수와 위치만).
 *
 * 실행 (시간대는 원장 브라우저와 같은 KST로):
 *   TZ=Asia/Seoul node scripts/report-parity.cjs [대시보드경로] [운영데이터.json]
 *   - 대시보드경로: 기본 ../studycore-dashboard (web/*.js, web/vendor/xlsx, 루트의 *.xlsx 사용)
 *   - 운영데이터.json: 선택. { students:[rpt_students 행], meta:{rpt_meta 행}, corrections:[rpt_corrections 행] }
 *     개인정보가 담기므로 저장소 밖 임시 폴더에 두고 확인 후 지운다.
 * 종료 코드: 차이가 하나라도 있으면 1
 */
/* eslint-disable @typescript-eslint/no-require-imports -- 대시보드 원본(CommonJS)과 컴파일 결과를 실행 중에 정한 경로로 불러오는 Node 스크립트 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const DASH = path.resolve(process.argv[2] || path.join(ROOT, "..", "studycore-dashboard"));
const PROD_JSON = process.argv[3] ? path.resolve(process.argv[3]) : null;

if (Intl.DateTimeFormat().resolvedOptions().timeZone !== "Asia/Seoul") {
  console.error("TZ=Asia/Seoul 로 실행하세요 (이벤트 로그 시각을 KST로 해석해야 대시보드와 같다)");
  process.exit(2);
}

// 1) 이식본 컴파일 (임시 폴더, CommonJS)
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "report-parity-"));
const calcDir = path.join(ROOT, "src", "domains", "report", "calc");
const files = ["aggregate.ts", "ingest.ts", "roster.ts", "corrections.ts"].map((f) => path.join(calcDir, f));
execFileSync(
  process.execPath,
  [
    path.join(ROOT, "node_modules", "typescript", "bin", "tsc"),
    ...files,
    path.join(ROOT, "src", "domains", "report", "model.ts"),
    "--outDir", OUT, "--module", "commonjs", "--target", "es2020", "--strict", "--skipLibCheck",
    "--rootDir", path.join(ROOT, "src", "domains", "report"),
  ],
  { stdio: "inherit" }
);
const NEW = {
  agg: require(path.join(OUT, "calc", "aggregate.js")),
  ing: require(path.join(OUT, "calc", "ingest.js")),
  ros: require(path.join(OUT, "calc", "roster.js")),
  cor: require(path.join(OUT, "calc", "corrections.js")),
};
const OLD = {
  agg: require(path.join(DASH, "web", "aggregate.js")),
  ing: require(path.join(DASH, "web", "ingest.js")),
  ros: require(path.join(DASH, "web", "roster.js")),
  cor: require(path.join(DASH, "web", "corrections.js")),
};
const X = require(path.join(DASH, "web", "vendor", "xlsx.full.min.js"));

// 2) 비교 도우미
let checks = 0;
let diffs = 0;
const clone = (v) => JSON.parse(JSON.stringify(v));
/** 첫 차이 위치(경로)만 찾는다. 값은 출력하지 않는다 */
function firstDiffPath(a, b, p = "") {
  if (a === b) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    return Number.isNaN(a) && Number.isNaN(b) ? null : p || "(root)";
  }
  if (Array.isArray(a) !== Array.isArray(b)) return p || "(root)";
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    // 키는 날짜·필드명·배열 번호라 개인정보가 아니다 (학생은 배열 번호로만 가리킨다)
    const d = firstDiffPath(a[k], b[k], Array.isArray(a) ? `${p}[${k}]` : `${p}.${k}`);
    if (d) return d;
  }
  // 키 순서까지 같아야 JSON 저장 결과가 같다
  if (JSON.stringify(Object.keys(a)) !== JSON.stringify(Object.keys(b))) return `${p} (키 순서)`;
  return null;
}
function same(label, a, b) {
  checks++;
  const d = firstDiffPath(clone(a), clone(b));
  if (d) {
    diffs++;
    console.error(`  ✗ ${label}: 차이 ${d}`);
  }
}
function readRows(file) {
  const wb = X.read(fs.readFileSync(file), { type: "buffer" });
  return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
}
function computeAll(mod, dataset, getCorr) {
  const out = {};
  dataset.students.forEach((s, i) => {
    Object.keys(s.months).forEach((ym) => { out[`${i}|${ym}`] = mod.agg.computeMonth(s, ym, dataset, getCorr); });
  });
  return out;
}
const getterOf = (corrMap) => (k, d) => corrMap[`${k}|${d}`] || null;

// 3) 엑셀 입력 (대시보드 저장소 루트의 실제 파일, 없으면 건너뜀)
const built = {};
for (const f of ["inout_raw.xlsx", "inout_log.xlsx"]) {
  const file = path.join(DASH, f);
  if (!fs.existsSync(file)) { console.log(`- ${f} 없음, 건너뜀`); continue; }
  const rows = readRows(file);
  const a = OLD.ing.buildFromRows(clone(rows));
  const b = NEW.ing.buildFromRows(clone(rows));
  same(`${f} buildFromRows`, a, b);
  built[f] = { a, b };
  if (a.ok && b.ok) {
    same(`${f} computeMonth 전체`, computeAll(OLD, a.dataset, null), computeAll(NEW, b.dataset, null));
    same(`${f} computeClassAverages`, OLD.agg.computeClassAverages(a.dataset, null), NEW.agg.computeClassAverages(b.dataset, null));
    console.log(`- ${f}: 학생 ${a.dataset.students.length}명, 월 ${a.dataset.months.length}개 비교`);
  }
}
if (built["inout_raw.xlsx"] && built["inout_log.xlsx"]) {
  const { a: ra, b: rb } = built["inout_raw.xlsx"];
  const { a: la, b: lb } = built["inout_log.xlsx"];
  if (ra.ok && la.ok) same("merge(raw, log)", OLD.ing.merge(clone(ra.dataset), clone(la.dataset)), NEW.ing.mergeDatasets(clone(rb.dataset), clone(lb.dataset)));
}
const rosterFile = path.join(DASH, "student-info.xlsx");
if (fs.existsSync(rosterFile)) {
  const rows = readRows(rosterFile);
  const a = OLD.ros.buildFromRows(clone(rows));
  const b = NEW.ros.buildRosterFromRows(clone(rows));
  same("명부 buildFromRows", a, b);
  const base = built["inout_raw.xlsx"];
  if (a.ok && b.ok && base && base.a.ok) {
    const ra = OLD.ros.applyToDataset(clone(base.a.dataset), a.roster);
    const rb = NEW.ros.applyRosterToDataset(clone(base.b.dataset), b.roster);
    same("명부 applyToDataset", ra, rb);
    OLD.ing.assignPhones(ra.dataset.students);
    NEW.ing.assignPhones(rb.dataset.students);
    same("assignPhones", ra.dataset, rb.dataset);
    console.log(`- 명부: ${a.roster.length}명 비교`);
  }
} else {
  console.log("- student-info.xlsx 없음, 건너뜀");
}

// 4) 운영 데이터 (보정 포함 실제 집계)
if (PROD_JSON) {
  const prod = JSON.parse(fs.readFileSync(PROD_JSON, "utf8"));
  const dataset = {
    months: prod.meta.months || [],
    openDays: prod.meta.open_days || {},
    classAverages: prod.meta.class_averages || {},
    students: prod.students.map((r) => ({
      key: r.key, name: r.name, phoneLast4: r.phone4, seat: r.seat,
      loginPhones: r.phones || [], phoneFromRoster: (r.phones || []).length > 0,
      profile: r.profile || null, months: (r.data && r.data.months) || {},
    })),
  };
  const corr = {};
  prod.corrections.forEach((c) => { corr[`${c.student_key}|${c.date}`] = c.payload; });
  same("운영 computeMonth 전체(보정 반영)", computeAll(OLD, dataset, getterOf(corr)), computeAll(NEW, dataset, getterOf(corr)));
  same("운영 computeClassAverages(보정 반영)", OLD.agg.computeClassAverages(dataset, getterOf(corr)), NEW.agg.computeClassAverages(dataset, getterOf(corr)));
  // 저장된 반 평균이 지금 계산과 같은지 (참고: 업로드 이후 보정이 추가되면 달라질 수 있음)
  const recomputed = NEW.agg.computeClassAverages(dataset, getterOf(corr));
  // jsonb는 키 순서를 바꿔 저장하므로 키를 정렬해 값만 비교한다
  const sorted = (o) => (o ? JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]])) : "null");
  const stale = Object.keys(dataset.classAverages).filter((m) => sorted(dataset.classAverages[m]) !== sorted(recomputed[m]));
  const months = Object.keys(computeAll(NEW, dataset, null)).length;
  console.log(`- 운영: 학생 ${dataset.students.length}명, 학생-월 ${months}건, 보정 ${prod.corrections.length}건 비교`);
  console.log(`  (참고) 저장된 반 평균과 재계산이 다른 월: ${stale.length ? stale.join(", ") : "없음"}`);
}

// 5) 보정 입력 파싱 (합성 사례)
const corrCases = [
  "입장 09:00:00 외출 12:00:00 재입장 13:00:00 퇴장(강제퇴장) 00:55:00",
  "입장 18:30:00 이동 19:00:00 재입장 19:10:00 외출 21:00:00 재입장 21:30:00 퇴장 23:59:59",
  "재입장 10:00:00 퇴장 12:00:00",
  "입장 10:00:00 외출 11:00:00",
  "출석 10:00:00 퇴장 12:00:00",
  "입장 10:00:00",
  "",
  "입장 23:00:00 퇴장 01:00:00",
  "입장 10:00:00 퇴장 09:00:00 퇴장 08:00:00",
];
corrCases.forEach((t, i) => same(`parseEventLog 사례 ${i + 1}`, OLD.cor.parseEventLog(t), NEW.cor.parseEventLog(t)));
for (let s = -3600; s <= 200000; s += 997) {
  same("clock/fmtHM", [OLD.cor.clock(s), OLD.cor.fmtHM(s)], [NEW.cor.clock(s), NEW.cor.fmtHM(s)]);
}

fs.rmSync(OUT, { recursive: true, force: true });
console.log(`\n비교 ${checks}건, 차이 ${diffs}건`);
process.exit(diffs ? 1 : 0);
