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
}

/** 승인할 처리 결과 한 줄 */
export type ApprovalRow = { id: string; message: string; kind: string; note: string }

/** 리뷰 형식이 아닌 하위 에이전트 결과. */
export type AgentResult = {
  toolUseId: string
  type: string
  description: string
  headings: string[]
  lines: string[]
  outcome: 'ok' | 'fail' | ''
  /** 마크다운 본문 앞부분 */
  body?: string
  at: number
}

/** 초안 카드 한 건(공용 hooks/drafts.tsx 의 DraftDoc 과 같은 모양). */
export type DraftDoc = {
  toolUseId: string
  reportId?: string
  kind: 'spec' | 'commit' | 'jira' | 'confluence' | 'message' | 'markdown'
  icon: string
  label: string
  path: string
  file: string
  title: string
  body: string
  missing?: boolean
  at: number
}

/** agent.spawn 으로 본 하위 에이전트. */
export type SpawnedAgent = { agentId: string; toolUseId: string; type: string; description?: string }

declare module 'claude-code' {
  interface PluginState {
    'blog-progress': {
      copiedCard: { key: string; ok: boolean } | null
      ready: Shaped<Readiness | null>
      /** 사용자 선택·승인을 기다리는 동안의 안내 글, 없으면 빈 문자열 */
      waiting: string
      tick: number
      /** 이 세션이 표를 보일 세션인지 */
      active: boolean
      /** [↻ 새로고침] 을 누른 뒤 다시 읽는 중 */
      refreshBusy: boolean
      /** /commit-status --pin 으로 고정했으면 빈 문자열이 아닌 값 */
      pin: string
      /** 저절로 보이는 커밋 준비 표를 [✕] 로 숨겼는지(이 세션) */
      bandHidden: boolean
      /** 리뷰 형식이 아닌 하위 에이전트 결과, 최근 20건 */
      agentResults: Shaped<AgentResult[]>
      /** 하위 에이전트 id → 그 Agent 호출의 tool_use_id */
      spawned: SpawnedAgent[]
      /** 초안 카드, 최근 20건(같은 파일은 최신 것만) */
      docs: Shaped<DraftDoc[]>
    }
  }
}
