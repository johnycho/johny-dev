/** 승인 요청 카드 한 건(bin/request-approval.sh --title … 이 남김) */
export type ApprovalRequest = {
  id: string
  sessionId: string
  /** 요청한 mod 의 범위(mod 마다 고정): 같은 범위의 세션에만 카드가 뜬다 */
  scope: string
  title: string
  detail: string
  cwd: string
  /** 요청 시각(초) */
  at: number
  /** 기다리는 동안 안 읽음·메모로 표시한 Orca 작업 공간 경로와 원래 메모 */
  orcaPath?: string
  prevComment?: string
  /** 요청한 Claude 가 --wait 로 턴을 끝내지 않고 결정을 기다리는지(그러면 결과 메시지를 따로 보내지 않는다) */
  wait?: boolean
  /** 요청한 세션의 작업 공간 경로(Orca). 이 mod 범위 밖이면 범위 안 세션 하나가 함께 기다린다 */
  origin?: string
}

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
      /** 승인 요청 카드(같은 범위) */
      requests: Shaped<ApprovalRequest[]>
      /** [승인]·[거절] 결과 안내 */
      reqMsg: string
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
