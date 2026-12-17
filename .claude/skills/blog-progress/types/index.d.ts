/** git 이 본 바뀐 파일 한 개와 그 파일의 폴리싱 지적 수 */
export type ChangedFile = { path: string; status: string; polish: number }

/** 미처리 피드백 한 건 */
export type PendingFeedback = { id: string; ts: string; text: string }

/** 커밋 준비 상태: 커밋 훅이 검사하는 것과 같은 항목 */
export type Readiness = {
  /** 미처리 피드백 수 */
  pending: number
  pendingItems: PendingFeedback[]
  /** rule-sync 확인(feedback.py check) 통과 여부와 실패 사유 */
  ruleSyncOk: boolean
  ruleSyncReasons: string[]
  /** 블로그 전체 폴리싱 지적 수, 스캔하지 못했으면 -1 */
  polishTotal: number
  polishByFile: { path: string; count: number }[]
  /** gh 활성 계정 */
  ghAccount: string
  changed: ChangedFile[]
  readAt: number
  polishAt: number
  /** 승인 대기 처리 결과(feedback.py table) */
  toApprove: ApprovalRow[]
  /** 승인을 기다리는 Claude 세션 수(bin/request-approval.sh 로 등록) */
  waiters: number
}

/** 승인할 처리 결과 한 줄 */
export type ApprovalRow = { id: string; message: string; kind: string; note: string }

declare module 'claude-code' {
  interface PluginState {
    'blog-progress': {
      ready: Shaped<Readiness | null>
      /** 사용자 선택·승인을 기다리는 동안의 안내 글, 없으면 빈 문자열 */
      waiting: string
      tick: number
      /** /blog --pin 으로 고정했는지 */
      pinned: boolean
      /** [승인] 버튼을 누른 결과 안내 */
      approveMsg: string
      /** [나중에]로 접어 둔 승인 요청의 내용 키(내용이 바뀌면 다시 보인다) */
      approveDismissed: string
      /** 운영체제 알림을 보낸 승인 요청의 내용 키 */
      approveNotified: string
    }
  }
}
