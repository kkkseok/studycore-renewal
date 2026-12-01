"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { createClient } from "@/lib/supabase/client";
import { useUserStore } from "@/stores/useUserStore";
import { getConsultationTodoCount } from "@/domains/consultation/service";
import { logger } from "@/lib/logger";

/** 상담 "할 일" 건수 전역 store (폴링 인스턴스 1개 보장) */
const useTodoCountStore = create<{
  count: number;
  setCount: (n: number) => void;
}>((set) => ({
  count: 0,
  setCount: (n) => set({ count: n }),
}));

/** 상담 화면이 목록을 새로 불러올 때 배지를 바로 맞춘다 (폴링을 기다리지 않음) */
export const setConsultationTodoCount = (n: number) =>
  useTodoCountStore.getState().setCount(n);

let pollingStarted = false;

/**
 * 상담 "할 일" 건수 (사이드바 배지). 원장·조교 모두 상담을 보므로 스태프 전체
 */
export function useConsultationTodoCount() {
  const isStaff = useUserStore((state) => state.isStaff);
  const isLoading = useUserStore((state) => state.isLoading);
  const count = useTodoCountStore((state) => state.count);
  const setCount = useTodoCountStore((state) => state.setCount);

  useEffect(() => {
    if (isLoading || !isStaff) {
      pollingStarted = false;
      return;
    }
    // 이미 다른 인스턴스에서 폴링 중이면 건너뛴다
    if (pollingStarted) return;
    pollingStarted = true;

    const supabase = createClient();
    const doFetch = async () => {
      try {
        setCount(await getConsultationTodoCount(supabase));
      } catch (error) {
        // 배지는 보조 정보: 이전 값을 유지하고 다음 주기에 다시 시도 (실패는 로그로 남긴다)
        logger.exception(error, "useConsultationTodoCount");
      }
    };

    void doFetch();
    const timer = setInterval(doFetch, 60_000);

    return () => {
      pollingStarted = false;
      clearInterval(timer);
    };
  }, [isStaff, isLoading, setCount]);

  return isStaff ? count : 0;
}
