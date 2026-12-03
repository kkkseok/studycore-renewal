"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Plus, Search, X } from "lucide-react";
import { Badge, Button, Pagination } from "@/components/common";
import { useToast } from "@/components/common/Toast";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { ConsultationDetailPanel } from "@/components/admin/consultations/ConsultationDetailPanel";
import { ConsultationIntakeModal } from "@/components/admin/consultations/ConsultationIntakeModal";
import {
  STATUS_BADGE_VARIANT,
  diffDays,
  displayName,
  programLabel,
  shortDate,
  stateLabel,
  toKSTDate,
} from "@/components/admin/consultations/labels";
import { setConsultationTodoCount } from "@/hooks/useConsultationTodoCount";
import { formatPhoneDisplay } from "@/hooks/usePhoneFormat";
import {
  getConsultation,
  getConsultationList,
  getConsultationTabCounts,
  weekStartKST,
} from "@/domains/consultation/service";
import {
  INFLOW_LABELS,
  INTAKE_CHANNEL_LABELS,
  consultationTabValues,
  todayKST,
  type Consultation,
  type ConsultationListItem,
  type ConsultationTab,
} from "@/domains/consultation/model";
import { createBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { useUserStore } from "@/stores/useUserStore";

const TABS: Array<{ value: ConsultationTab; label: string }> = [
  { value: "todo", label: "할 일" },
  { value: "active", label: "진행 중" },
  { value: "closed", label: "종료" },
  { value: "all", label: "전체" },
];

const EMPTY_TEXT: Record<ConsultationTab, string> = {
  todo: "할 일이 없습니다. 진행 중인 문의에 모두 다음 조치일이 잡혀 있습니다.",
  active: "진행 중인 문의가 없습니다.",
  closed: "종료된 문의가 없습니다.",
  all: "상담 문의가 없습니다.",
};

const PAGE_SIZE = 20;

/** 이 일수 이상 연락이 없으면 강조 (엑셀 대장의 "7일+ 미처리") */
const STALE_DAYS = 7;

/** 다음 조치일 표시: 지났으면 강조. 조치일이 없는 연락함 건은 비워 둔다 (할 일 탭에 있다는 것 자체가 표시) */
function NextAction({ item, today }: { item: ConsultationListItem; today: string }) {
  if (item.status === "done") return null;
  if (!item.next_action_at) {
    return item.status === "new" ? (
      <span className="text-[var(--color-status-warning)]">첫 연락 필요</span>
    ) : null;
  }
  const late = diffDays(item.next_action_at, today);
  return (
    <span className={late > 0 ? "text-[var(--color-status-error)]" : "text-ink"}>
      {shortDate(item.next_action_at)}
      {late > 0 ? ` (${late}일 지남)` : late === 0 ? " (오늘)" : ""}
    </span>
  );
}

export default function AdminConsultationsPage() {
  const supabase = createBrowserClient();
  const { toast } = useToast();
  // 종료·판정·연결·삭제·기본정보 수정은 원장 권한. 조교는 조회와 접수·기록만
  const { canAccessAdmin } = useUserStore();

  const [items, setItems] = useState<ConsultationListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<ConsultationTab, number> | null>(null);
  // 탭·이번 주 필터·열린 문의는 주소(?tab=&week=1&id=)에 남긴다 → 새로고침해도 보던 곳으로 돌아온다
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<ConsultationTab>(() => {
    const t = searchParams.get("tab");
    return consultationTabValues.find((v) => v === t) ?? "todo";
  });
  // 대시보드 "이번 주 문의"에서 들어온 필터: 이번 주(월요일부터) 접수한 문의만
  const [weekOnly, setWeekOnly] = useState(() => searchParams.get("week") === "1");
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Consultation | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isIntakeOpen, setIsIntakeOpen] = useState(false);

  const today = todayKST();
  const weekStart = weekStartKST(today);

  // 늦게 도착한 이전 조회 응답이 최신 화면을 덮어쓰지 않도록 마지막 조회만 반영
  const fetchSeq = useRef(0);

  const fetchData = useCallback(
    async (options?: { silent?: boolean }) => {
      const seq = ++fetchSeq.current;
      if (!options?.silent) setIsLoading(true);
      try {
        const [list, tabCounts] = await Promise.all([
          getConsultationList(supabase, {
            tab,
            search,
            inquiredFrom: weekOnly ? weekStart : undefined,
            page,
            pageSize: PAGE_SIZE,
          }),
          getConsultationTabCounts(supabase),
        ]);
        if (seq !== fetchSeq.current) return;
        // 마지막 페이지의 항목이 빠져 페이지가 범위를 벗어나면 마지막 페이지로 옮긴다
        const lastPage = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setItems(list.consultations);
        setTotal(list.total);
        setCounts(tabCounts);
        setConsultationTodoCount(tabCounts.todo);
      } catch {
        if (seq !== fetchSeq.current) return;
        // 범위를 벗어난 페이지 요청은 서버가 오류(416)로 답한다 → 첫 페이지에서 다시 조회
        if (page > 1) {
          setPage(1);
          return;
        }
        toast({ variant: "error", description: "상담 목록을 불러오지 못했습니다." });
      } finally {
        if (seq === fetchSeq.current) setIsLoading(false);
      }
    },
    [supabase, tab, search, weekOnly, weekStart, page, toast]
  );

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 검색어 입력이 멈추면 반영.
  // 검색은 탭과 상관없이 전체에서 찾는다 (종료된 문의를 "할 일"에서 찾다 못 찾는 일을 막는다).
  // 검색을 시작하면 "전체" 탭으로 옮기고, 검색어를 지우면 보던 탭으로 돌아간다.
  const tabBeforeSearch = useRef<ConsultationTab | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const term = searchInput.trim();
      setSearch(term);
      setPage(1);
      if (term) {
        setTab((current) => {
          if (current !== "all" && tabBeforeSearch.current === null) {
            tabBeforeSearch.current = current;
          }
          return "all";
        });
      } else if (tabBeforeSearch.current) {
        setTab(tabBeforeSearch.current);
        tabBeforeSearch.current = null;
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const handleTabChange = (next: ConsultationTab) => {
    // 검색 중에 탭을 직접 고르면 그 탭 안에서 찾는다 (검색어를 지워도 이 탭에 머문다)
    tabBeforeSearch.current = null;
    setTab(next);
    setPage(1);
  };

  // 저장 응답이 늦게 도착했을 때 그 사이 다른 문의를 열었으면 선택을 되돌리지 않는다
  const handleChanged = (updated: Consultation) => {
    setSelected((prev) => (prev?.id === updated.id ? updated : prev));
    // 탭 이동(예: 할 일 → 진행 중)·건수·마지막 기록이 바뀌므로 목록을 조용히 다시 불러온다
    void fetchData({ silent: true });
  };

  const handleDeleted = (id: string) => {
    setSelected((prev) => (prev?.id === id ? null : prev));
    void fetchData({ silent: true });
  };

  // 저장하지 않은 상담 기록이 있으면 닫기·다른 문의 열기 전에 묻는다 (패널이 새로 만들어지며 입력이 사라진다)
  const hasLogDraft = useRef(false);
  const handleLogDraftChange = useCallback((has: boolean) => {
    hasLogDraft.current = has;
  }, []);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const leaveGuard = (action: () => void) => {
    if (hasLogDraft.current) setPendingLeave(() => action);
    else action();
  };

  // 선택을 바꾸거나 닫을 때마다 순번을 올린다 → 그 전에 시작한 문의 조회(이전 이력·?id=)가
  // 늦게 도착해도 닫은 상세를 다시 열거나 방금 고른 문의를 바꾸지 않는다
  const openSeq = useRef(0);
  // 불러오는 중인 ?id= (주소에서 지우지 않으려고 기억한다)
  const pendingId = useRef<string | null>(null);
  const select = (next: Consultation | null) => {
    openSeq.current++;
    // 직접 고르거나 닫았으면 불러오던 ?id=는 버린다 — 남겨 두면 닫은 뒤 주소에 그 id가 되살아나 새로고침 때 열린다
    pendingId.current = null;
    setSelected(next);
  };
  const selectItem = (item: Consultation) => {
    if (item.id === selected?.id) return;
    leaveGuard(() => select(item));
  };
  const closePanel = () => leaveGuard(() => select(null));
  const handleOpenOther = async (id: string) => {
    const seq = ++openSeq.current;
    try {
      const other = await getConsultation(supabase, id);
      if (seq !== openSeq.current) return;
      // 조회를 기다리는 동안 적기 시작한 기록이 있으면 여기서도 묻는다 (누를 때는 비어 있었다)
      if (other) leaveGuard(() => select(other));
      else toast({ variant: "error", description: "문의를 찾을 수 없습니다." });
    } catch {
      if (seq === openSeq.current) {
        toast({ variant: "error", description: "문의를 불러오지 못했습니다." });
      }
    }
  };

  // 대시보드 등에서 ?id=로 들어오거나 새로고침하면 그 문의를 바로 연다
  const [urlTick, setUrlTick] = useState(0);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) return;
    pendingId.current = id;
    void handleOpenOther(id).finally(() => {
      if (pendingId.current === id) pendingId.current = null;
      // 못 찾았거나 그 사이 닫았으면 주소에 남은 id를 지우도록 주소를 다시 맞춘다
      setUrlTick((n) => n + 1);
    });
    // 첫 진입 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 보던 탭·필터·문의를 주소에 맞춘다. 검색어(이름·전화번호)는 주소에 넣지 않고, 문의는 id만 남긴다.
  // 검색 중에는 자동으로 옮겨진 "전체"가 아니라 보던 탭을 남긴다
  const selectedId = selected?.id ?? null;
  // 사이드바 "상담"을 다시 눌러 주소만 비워져도(화면은 그대로) 보던 상태로 다시 맞춘다
  const urlQuery = searchParams.toString();
  useEffect(() => {
    const sp = new URLSearchParams();
    const urlTab = search ? (tabBeforeSearch.current ?? tab) : tab;
    if (urlTab !== "todo") sp.set("tab", urlTab);
    if (weekOnly) sp.set("week", "1");
    // 불러오는 중인 ?id=는 지우지 않는다
    const id = selectedId ?? pendingId.current;
    if (id) sp.set("id", id);
    const qs = sp.toString();
    const next = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (next !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, "", next);
    }
  }, [tab, search, weekOnly, selectedId, urlQuery, urlTick]);

  const handleCreated = (created: Consultation) => {
    setIsIntakeOpen(false);
    leaveGuard(() => select(created));
    void fetchData({ silent: true });
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);
  // 상세 패널이 열리면 목록이 좁아진다(1280px에서 약 520px). 그 폭에서는 "마지막 기록" 칸을 숨겨
  // 다음 조치·문의일이 가로 스크롤 뒤로 밀리지 않게 한다. 휴대폰에서도 숨긴다
  const lastLogCell = selected ? "hidden min-[1440px]:table-cell" : "hidden sm:table-cell";

  return (
    <div>
      {/* 좁은 화면에서 상세를 보는 동안에는 목록이 가려지므로 탭·검색·추가도 함께 숨긴다 (검색해도 결과가 안 보였다) */}
      <div
        className={cn(
          "mb-3 flex flex-wrap items-center justify-between gap-2",
          selected && "hidden xl:flex"
        )}
      >
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="상담 목록 구분">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => handleTabChange(t.value)}
              className={`border px-3 py-1.5 text-body cursor-pointer transition-colors duration-200 ${
                tab === t.value
                  ? "border-navy bg-navy text-white"
                  : "border-rule bg-white text-ink hover:border-navy"
              }`}
            >
              {t.label}
              {counts && (
                <span className="ml-1.5 text-caption tabular-nums">{counts[t.value]}</span>
              )}
            </button>
          ))}
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <label className="relative block flex-1 sm:w-60 sm:flex-none">
            <span className="sr-only">이름 또는 연락처 검색</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="input-admin"
              // input-admin의 좌우 패딩보다 우선해 아이콘 자리를 비운다
              style={{ paddingLeft: "2rem" }}
              placeholder="이름 또는 연락처"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </label>
          <Button type="button" size="sm" onClick={() => setIsIntakeOpen(true)} className="shrink-0">
            <Plus className="mr-1 h-4 w-4" aria-hidden />
            문의 추가
          </Button>
        </div>
      </div>

      <div
        className={cn(
          // grid-cols-1(minmax(0,1fr)): 표가 넓어도 칸이 화면 밖으로 늘어나지 않게 한다
          "grid grid-cols-1 gap-4 items-start",
          selected && "xl:grid-cols-[minmax(0,1fr)_440px]"
        )}
      >
        <div className={cn(selected && "hidden xl:block")}>
          {weekOnly && (
            <div className="mb-2 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 border border-navy bg-white py-1 pl-2.5 pr-1 text-body text-navy">
                이번 주 접수({shortDate(weekStart)}부터){!isLoading && ` ${total}건`}
                <button
                  type="button"
                  onClick={() => {
                    setWeekOnly(false);
                    setPage(1);
                  }}
                  aria-label="이번 주 접수 필터 해제"
                  className="p-0.5 text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </span>
            </div>
          )}
          <div className="border border-rule bg-white overflow-x-auto">
            {/* 휴대폰에서는 이름·다음 조치·문의일만 보여 가로 스크롤 없이 훑는다 */}
            <table className={`w-full text-left ${selected ? "" : "sm:min-w-[640px]"}`}>
              <thead>
                <tr className="border-b border-rule bg-stone text-caption text-muted">
                  <th scope="col" className="px-3 py-2 font-normal">이름</th>
                  <th scope="col" className="hidden sm:table-cell px-3 py-2 font-normal whitespace-nowrap">
                    프로그램 · 유입
                  </th>
                  <th scope="col" className={`${lastLogCell} px-3 py-2 font-normal`}>마지막 기록</th>
                  <th scope="col" className="px-3 py-2 font-normal whitespace-nowrap">다음 조치</th>
                  <th scope="col" className="px-3 py-2 font-normal whitespace-nowrap">문의일</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-body text-muted">
                      불러오는 중...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-body text-muted">
                      {search
                        ? "검색 결과가 없습니다."
                        : weekOnly
                          ? "이번 주에 접수한 문의가 없습니다."
                          : EMPTY_TEXT[tab]}
                    </td>
                  </tr>
                ) : (
                  items.map((item) => {
                    // 마지막 실제 연락(없으면 문의일) 이후 지난 날
                    const lastContact = item.last_contact_at
                      ? toKSTDate(item.last_contact_at)
                      : null;
                    const elapsed = diffDays(lastContact ?? item.inquired_at, today);
                    // 기본값(웹 접수·유입 미확인)은 표시하지 않고 예외만 보인다. 상태는 늘 표시(원장 요청 2026-12-03)
                    const program = item.program
                      ? programLabel(item.program, item.season_year)
                      : null;
                    const source = [
                      item.inflow && item.inflow !== "unknown" ? INFLOW_LABELS[item.inflow] : null,
                      item.intake_channel !== "web"
                        ? INTAKE_CHANNEL_LABELS[item.intake_channel]
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <tr
                        key={item.id}
                        tabIndex={0}
                        aria-selected={selected?.id === item.id}
                        onClick={() => selectItem(item)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            selectItem(item);
                          }
                        }}
                        className={cn(
                          "border-b border-rule last:border-b-0 cursor-pointer transition-colors duration-200 align-top",
                          selected?.id === item.id ? "bg-stone" : "hover:bg-stone"
                        )}
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-body font-medium text-ink whitespace-nowrap">
                              {displayName(item.name)}
                            </span>
                            <Badge
                              variant={STATUS_BADGE_VARIANT[item.status]}
                              size="sm"
                              className="shrink-0 whitespace-nowrap"
                            >
                              {stateLabel(item.status, item.outcome)}
                            </Badge>
                          </div>
                          <p className="text-caption text-muted whitespace-nowrap tabular-nums">
                            {[item.grade, formatPhoneDisplay(item.phone)]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </td>
                        <td className="hidden sm:table-cell px-3 py-2.5">
                          {program && (
                            <p className="text-body text-ink whitespace-nowrap">{program}</p>
                          )}
                          {source && (
                            <p className="text-caption text-muted whitespace-nowrap">{source}</p>
                          )}
                        </td>
                        <td className={`${lastLogCell} px-3 py-2.5`}>
                          {item.last_log ? (
                            <>
                              <p className="text-body text-ink line-clamp-2">
                                {item.last_log.content}
                              </p>
                              <p className="text-caption text-muted">
                                {shortDate(toKSTDate(item.last_log.contacted_at))}
                              </p>
                            </>
                          ) : item.message ? (
                            // 기록이 없으면 신청 때 남긴 문의 내용을 흐리게 보여 준다
                            <p className="text-body text-muted line-clamp-2">{item.message}</p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-body whitespace-nowrap">
                          <NextAction item={item} today={today} />
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <p className="text-body text-ink">{shortDate(item.inquired_at)}</p>
                          {item.status !== "done" && (
                            <p
                              className={`text-caption ${
                                elapsed >= STALE_DAYS
                                  ? "text-[var(--color-status-error)]"
                                  : "text-muted"
                              }`}
                            >
                              {elapsed <= 0
                                ? lastContact
                                  ? "오늘 연락"
                                  : "오늘 문의"
                                : lastContact
                                  ? `연락 후 ${elapsed}일`
                                  : `문의 후 ${elapsed}일`}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="mt-4">
              <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
            </div>
          )}
        </div>

        {selected && (
          // 상단 바(48px) 아래에 붙인다. top-4였을 때 스크롤하면 이름·번호가 상단 바 뒤로 가려졌다
          <div className="xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto">
            {/* 좁은 화면: 목록이 가려져 있으므로 어디로 돌아가는지 적은 복귀 버튼 */}
            <button
              type="button"
              onClick={closePanel}
              className="mb-2 inline-flex items-center gap-1 text-body text-muted hover:text-ink transition-colors duration-200 cursor-pointer xl:hidden"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              {TABS.find((t) => t.value === tab)?.label} 목록으로
            </button>
            {/* key: 문의가 바뀌면 패널을 새로 만들어 이전 문의의 입력·후보·이력이 섞이지 않게 한다 */}
            <ConsultationDetailPanel
              key={selected.id}
              consultation={selected}
              canManage={canAccessAdmin}
              onChanged={handleChanged}
              onDeleted={handleDeleted}
              onClose={closePanel}
              onOpenOther={(id) => leaveGuard(() => void handleOpenOther(id))}
              onLogDraftChange={handleLogDraftChange}
            />
          </div>
        )}
      </div>

      <ConsultationIntakeModal
        isOpen={isIntakeOpen}
        canManage={canAccessAdmin}
        onClose={() => setIsIntakeOpen(false)}
        onCreated={handleCreated}
      />

      <ConfirmModal
        isOpen={pendingLeave !== null}
        onClose={() => setPendingLeave(null)}
        onConfirm={() => {
          pendingLeave?.();
          setPendingLeave(null);
        }}
        title="작성 중인 상담 기록이 있습니다"
        description="저장하지 않고 나가면 적어 둔 내용이 사라집니다."
        confirmText="저장하지 않고 나가기"
        cancelText="계속 작성"
        variant="warning"
      />
    </div>
  );
}
