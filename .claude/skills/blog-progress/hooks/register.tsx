// blog-progress: johny-dev 커밋 준비 상태를 보여 준다.
//   - 입력창 위 표: 미처리 피드백·폴리싱 지적·rule-sync 승인·gh 계정·변경된 파일 (바뀐 것이 있거나 고정했을 때)
//   - 선택지 질문·계획 승인 창이 떠 있는 동안 대기 줄과 운영체제 알림
//   - rule-sync 승인만 남으면 대응표 카드(승인은 Claude 가 approve.sh 를 단독 실행해 guard-approval 확인 창으로 받는다)
// 커밋 훅(require-rule-sync·require-polishing·check-git-account)이 검사하는 것을 커밋 전에 미리 보여 줄 뿐, 아무것도 바꾸지 않는다.
//   - 작업용 경로의 초안(작업 지시서·커밋 메시지·Jira·Confluence·메시지·마크다운)을 실행 기록 아래 카드로
//   - 받은 메시지(하위 에이전트·다른 세션)를 접힌 한 줄 대신 펼친 카드로, 리뷰 형식이 아닌 하위 에이전트 결과는 실행 기록 아래 카드로
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { AgentResult, ApprovalRow, ChangedFile, PendingFeedback, Readiness, SpawnedAgent } from '../types'
import { CardRule } from './markdown'
import { AnswerDraftCard, BlockedCard, DraftCard, addDraft, bashDrafts, blockedReason, callNeedsCard, draftsFromText, draftsFromToolCall, inputDraft, parseAnswerDrafts } from './drafts'
import type { AnswerDraft, DraftDoc } from './drafts'
import { AgentResultCard, FindingsCard, IncomingCard, parseAgentResult, parseFindings, parseIncoming } from './messages'
import { BoardHeader, buttonsWidth } from './header'
import { RuleSyncCard, ruleSyncCommandOf } from './rulesync'
import { isPrintedOutput, runStatus } from './status-command'
import { EMPTY, Table, cellWidth, fitBoxWidth } from './table'
import type { Cell, Col, Part, Ui } from './table'
import { COPIED_MS, keyOf, withCopyButtons } from './copy'
import type { CopiedState } from './copy'

type Dollar = EngineInterface

const FAST_MS = 30_000
const POLISH_MS = 120_000
const FRAME_MS = 120
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const ACCOUNT = 'johnycho'

const ready = atom({ plugin: 'blog-progress', key: 'ready' } as const, null, { shape: 'ready-3' })
const waiting = atom({ plugin: 'blog-progress', key: 'waiting' } as const, '')
const tick = atom({ plugin: 'blog-progress', key: 'tick' } as const, 0)
// 이 세션이 표를 보일 세션인지. 입력창 위 영역은 session.start 가 끝나기 전에 처음 그려지므로, 그리는 쪽이 이 값을 읽어 두어야 판정이 끝날 때 다시 그려진다
const active = atom({ plugin: 'blog-progress', key: 'active' } as const, false)
// [🔄] 을 누른 뒤 다시 읽는 중인지
const refreshBusy = atom({ plugin: 'blog-progress', key: 'refreshBusy' } as const, false)
/** /commit-status --pin 으로 고정했으면 빈 문자열이 아닌 값 */
const pin = atom({ plugin: 'blog-progress', key: 'pin' } as const, '')
/** 저절로 보이는 커밋 준비 표를 [✖️] 로 숨겼는지(이 세션). /commit-status 를 실행하면 다시 보인다 */
const bandHidden = atom({ plugin: 'blog-progress', key: 'bandHidden' } as const, false)

// 리뷰 형식이 아닌 하위 에이전트 결과(실행 기록 아래 카드)와, 백그라운드 결과를 원래 실행 기록에 붙이려고 둔 하위 에이전트 id → tool_use_id
const agentResults = atom({ plugin: 'blog-progress', key: 'agentResults' } as const, [] as AgentResult[], { shape: 'agentResults-1' })
const spawned = atom({ plugin: 'blog-progress', key: 'spawned' } as const, [] as SpawnedAgent[])
// 작업용 경로의 초안(작업 지시서·커밋 메시지·Jira·Confluence·메시지·마크다운). 같은 파일은 최신 것만
const docs = atom({ plugin: 'blog-progress', key: 'docs' } as const, [] as DraftDoc[], { shape: 'docs-1' })
// 방금 복사한 카드: 버튼 글자를 잠깐 ✓ 복사됨 으로 바꿔 보인다
const copiedCard = atom({ plugin: 'blog-progress', key: 'copiedCard' } as const, null as CopiedState)

async function saveAgentResult($: EngineInterface, a: { toolUseId: string; type: string; description: string }, text: string): Promise<void> {
  // 리뷰 형식(## Critical …)도 이 mod 에는 리뷰 카드가 따로 없으므로 결과 카드로 전부 펼친다
  if (!text.trim()) return
  const one: AgentResult = { ...parseAgentResult(text), toolUseId: a.toolUseId, type: a.type || 'agent', description: a.description, at: await $.clock.now() }
  await update($, agentResults, list => [...list.filter(o => o.toolUseId !== a.toolUseId), one].slice(-20))
}

// ---------------------------------------------------------------- 읽기·해석 (순수 함수)

/** `feedback.py status` 의 "미처리 n" 을 읽는다. */
export function pendingCount(status: string): number {
  return Number(status.match(/미처리 (\d+)/)?.[1] ?? 0)
}

/** `feedback.py pending` 의 `=== F0001 (시각)` 블록을 읽는다. */
export function parsePending(text: string): PendingFeedback[] {
  const out: PendingFeedback[] = []
  const blocks = text.split(/^=== /m).slice(1)
  for (const b of blocks) {
    const m = b.match(/^(F\d+) \(([^)]*)\)\n([\s\S]*)$/)
    if (!m) continue
    const body = (m[3] ?? '').split(/\n미처리 \d+건/)[0]?.trim() ?? ''
    out.push({ id: m[1] ?? '', ts: (m[2] ?? '').replace('T', ' ').slice(5, 16), text: body.replace(/\s+/g, ' ').slice(0, 120) })
  }
  return out
}

/** 폴리싱 스캔 출력의 파일별 지적(`  blog/x.mdx — 3건`)과 총계(`총 n건`)를 읽는다. */
export function parsePolish(text: string): { total: number; byFile: { path: string; count: number }[] } {
  const byFile: { path: string; count: number }[] = []
  for (const m of text.matchAll(/^\s+((?:blog|static)\/\S+) — (\d+)건/gm)) byFile.push({ path: m[1] ?? '', count: Number(m[2]) })
  const total = Number(text.match(/^총 (\d+)건/m)?.[1] ?? byFile.reduce((a, f) => a + f.count, 0))
  return { total, byFile }
}

/** `git status --porcelain` 을 읽는다. */
export function parseChanged(text: string): { path: string; status: string }[] {
  return text
    .split('\n')
    .filter(l => l.trim())
    .map(l => {
      const code = l.slice(0, 2)
      const path = l.slice(3).replace(/^"|"$/g, '')
      const status = code.includes('?') ? '새 파일' : code.includes('D') ? '삭제' : code.includes('A') ? '추가' : code.includes('R') ? '이름 변경' : '수정'
      return { path, status }
    })
}

/** `gh auth status` 출력에서 활성 계정을 찾는다. */
export function activeAccount(text: string): string {
  let current = ''
  for (const line of text.split('\n')) {
    const m = line.match(/Logged in to github\.com account (\S+)/)
    if (m) current = m[1] ?? ''
    if (/Active account: true/.test(line) && current) return current
  }
  return ''
}

/** `feedback.py table` 의 마크다운 표(id·메시지·처리·근거)를 읽는다. */
export function parseApprovalTable(text: string): ApprovalRow[] {
  return text
    .split('\n')
    .filter(l => /^\| F\d+ \|/.test(l))
    .map(l => {
      const c = l.split('|').map(x => x.trim())
      return { id: c[1] ?? '', message: c[2] ?? '', kind: c[3] ?? '', note: c[4] ?? '' }
    })
}

/** 미처리 피드백이 없고 승인만 남았으면 true. 회귀 테스트 실패 같은 다른 사유가 있으면 승인으로 풀리지 않는다. */
export function needsApproval(r: Pick<Readiness, 'pending' | 'ruleSyncOk' | 'ruleSyncReasons'>): boolean {
  if (r.pending > 0 || r.ruleSyncOk || r.ruleSyncReasons.length === 0) return false
  return r.ruleSyncReasons.every(x => /승인 도장 없음|미승인 처리 결과|승인 뒤 파일이 바뀜/.test(x))
}

// ---------------------------------------------------------------- 조회

let root = ''

async function run($: Dollar, argv: string[]): Promise<{ code: number; out: string }> {
  const r = await $.process.run(argv, { cwd: root, timeoutMs: 60_000 })
  return { code: r.exitCode, out: `${r.stdout}\n${r.stderr}` }
}

const FEEDBACK = '.ai-agent-common/skills/rule-sync/feedback.py'

/** 갱신이 겹쳐 하위 프로세스가 여러 벌 돌지 않게 한다. 진행 중이면 새로 돌리지 않고 그 갱신이 끝나길 기다린다 */
let inflight: Promise<void> | null = null

function refresh($: Dollar, withPolish: boolean): Promise<void> {
  inflight ??= readAll($, withPolish).finally(() => {
    inflight = null
  })
  return inflight
}

async function readAll($: Dollar, withPolish: boolean): Promise<void> {
  try {
    const before = await read($, ready)
    const status = await run($, ['python3', FEEDBACK, 'status'])
    const pend = await run($, ['python3', FEEDBACK, 'pending'])
    const check = await run($, ['python3', FEEDBACK, 'check'])
    const gh = await run($, ['gh', 'auth', 'status'])
    const git = await run($, ['git', 'status', '--porcelain', '--untracked-files=all'])
    const table = await run($, ['python3', FEEDBACK, 'table'])
    let polishTotal = before?.polishTotal ?? -1
    let polishByFile = before?.polishByFile ?? []
    let polishAt = before?.polishAt ?? 0
    if (withPolish || !before) {
      const scan = await run($, ['bash', '-c', 'shopt -s nullglob; python3 .ai-agent-common/skills/blog-polishing/scan-polishing.py --check blog/*.mdx static/diagrams/*.html'])
      const p = parsePolish(scan.out)
      polishTotal = p.total
      polishByFile = p.byFile
      polishAt = await $.clock.now()
    }
    const changed: ChangedFile[] = parseChanged(git.out).map(c => ({ ...c, polish: polishByFile.find(f => f.path === c.path)?.count ?? 0 }))
    const value: Readiness = {
      pending: pendingCount(status.out),
      pendingItems: parsePending(pend.out),
      ruleSyncOk: check.code === 0,
      ruleSyncReasons: check.code === 0 ? [] : check.out.split('\n').filter(l => /^\s+- /.test(l)).map(l => l.replace(/^\s+- /, '').trim()),
      polishTotal,
      polishByFile,
      ghAccount: activeAccount(gh.out),
      changed,
      readAt: await $.clock.now(),
      polishAt,
      toApprove: parseApprovalTable(table.out),
    }
    await update($, ready, () => value)
  } catch {
    // 조회에 실패하면 이전 값을 그대로 둔다
  }
}

// ---------------------------------------------------------------- 그리기

const READY_COLS: Col[] = [
  { title: '피드백', width: 12, min: 8 },
  { title: '폴리싱', width: 12, min: 8 },
  { title: '승인', width: 14, min: 8, drop: 2 },
  { title: '계정', width: 24, min: 10, drop: 1 },
  { title: '변경된 파일', width: 10, min: 8, drop: 3 },
]

function readinessRow(r: Readiness): Cell[] {
  const feedback: Part = r.pending === 0 ? { text: '✅ 0', color: 'success' } : { text: `💬 ${r.pending}`, color: 'warning', bold: true }
  const polish: Part = r.polishTotal < 0 ? EMPTY : r.polishTotal === 0 ? { text: '✅ 0', color: 'success' } : { text: `✏️ ${r.polishTotal}`, color: 'warning', bold: true }
  const stale = r.ruleSyncReasons.some(x => x.includes('승인 뒤 파일이 바뀜'))
  const approval: Part = r.ruleSyncOk ? { text: '✅', color: 'success' } : stale ? { text: '✍️ 다시', color: 'warning', bold: true } : { text: '✍️', color: 'warning' }
  const account: Part = r.ghAccount === ACCOUNT ? { text: `✅ ${ACCOUNT}`, color: 'success' } : { text: `🔑 ${r.ghAccount || '?'} → ${ACCOUNT}`, color: 'warning' }
  const changed: Part = r.changed.length === 0 ? EMPTY : { text: `📝 ${r.changed.length}개` }
  return [feedback, polish, approval, account, changed]
}

function isReady(r: Readiness): boolean {
  return r.pending === 0 && r.polishTotal === 0 && r.ruleSyncOk && r.ghAccount === ACCOUNT
}

const STATUS_COMMAND = 'commit-status'
const STATUS_WHAT = '커밋 준비'

/**
 * 커밋 준비 상자 제목 뒤 신호등: 🟢 바로 커밋할 수 있음, 🟡 승인·폴리싱·gh 계정 같은 남은 일이 있음,
 * 🔴 처리하지 않은 피드백이 있어 커밋할 수 없음. 아직 읽지 못했으면 표시하지 않는다.
 */
export function readySignalOf(r: Readiness | null): string {
  if (!r) return ''
  if (isReady(r)) return '🟢 커밋 가능'
  if (r.pending > 0) return '🔴 커밋 불가'
  return '🟡 조치 필요'
}

function readyTitleOf(r: Readiness | null): string {
  const signal = readySignalOf(r)
  return signal ? `🚦 커밋 준비  ${signal}` : '🚦 커밋 준비'
}

/** 커밋 준비 상자(입력창 위·/commit-status 출력 카드): 피드백·폴리싱·승인·계정·변경된 파일과 rule-sync 가 막는 이유 */
function ReadyBox(p: { ui: Ui; r: Readiness | null; screen: number; frame: number; busy: boolean; onRefresh: () => void; onClose?: () => void }) {
  const { ui, r } = p
  const { Box, Text } = ui
  const title = readyTitleOf(r)
  // 넓은 화면에서는 내용 폭에서 멈추고, 좁으면 화면 폭에 맞춘다
  const outer = r ? fitBoxWidth(p.screen, [{ cols: READY_COLS, rows: [readinessRow(r)] }], [cellWidth(title) + buttonsWidth(Boolean(p.onClose)) + 1]) : Math.min(p.screen, 60)
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={r && isReady(r) ? 'success' : 'claude'} paddingLeft={1} width={outer}>
      <BoardHeader ui={ui} title={title} onRefresh={p.onRefresh} onClose={p.onClose} busy={p.busy} frame={p.frame} />
      <CardRule ui={ui} width={outer - 3} />
      <Box flexDirection="column" gap={1} marginTop={1}>
      {!r && <Text color="subtle">읽는 중…</Text>}
      {r && <Table ui={ui} avail={outer - 3} cols={READY_COLS} rows={[readinessRow(r)]} />}
      {r?.ruleSyncReasons.map(x => (
        <Text key={x} color="subtle" wrap="wrap">
          {`- ${x}`}
        </Text>
      ))}
      </Box>
    </Box>
  )
}

/** /commit-status 기록용 요약(마크다운 표) */
async function statusSummary($: EngineInterface): Promise<string> {
  const r = await read($, ready)
  if (!r) return '읽는 중입니다.'
  const cells = readinessRow(r).map(c => ('text' in c ? c.text : 'parts' in c ? c.parts.map(x => x.text).join('') : ''))
  const out = [`| ${READY_COLS.map(c => c.title).join(' | ')} |`, `|${READY_COLS.map(() => '---').join('|')}|`, `| ${cells.join(' | ')} |`]
  if (r.ruleSyncReasons.length > 0) out.push('', ...r.ruleSyncReasons.map(x => `- ${x}`))
  return out.join('\n')
}

// ---------------------------------------------------------------- 등록

function inside(cwd: string, root: string): boolean {
  return cwd === root || cwd.startsWith(`${root}/`)
}

/** 폴리싱 스캔(scan-polishing.py) 출력을 파일별 지적 목록 카드로. 스캔 명령이 아니면 null. */
export function polishScanDraft(command: string, stdout: string): AnswerDraft | null {
  if (!/scan-polishing\.py/.test(command) || /--allow\b/.test(command)) return null
  const total = stdout.match(/총\s*(\d+)건/)?.[1] ?? '?'
  const md = stdout
    .split('\n')
    .map(l => (/^###\s/.test(l) ? l : /^\s+\[[^\]]+\]\s+\d+:/.test(l) ? `- ${l.trim()}` : /^\s+\S.*—\s*\d+건$/.test(l) ? `- ${l.trim()}` : /^(총|※)/.test(l.trim()) ? l.trim() : ''))
    .filter(Boolean)
    .join('\n')
  return { kind: 'markdown', icon: '✏️', label: `폴리싱 스캔  총 ${total}건`, repo: '', base: '', files: [], title: '', body: md, trailers: [] }
}

const REVIEW_GROUPS = ['지양어', 'MDX·렌더', '프론트매터·구조', '다이어그램', '코드 정렬', '인용·사실', '링크·중복', '문장 품질']

/** blog-review 리포트 요약: 심각도별 지적 수, 필수 지적, 완료 체크리스트 진행. 리포트가 아니면 null. */
export function blogReviewSummary(text: string): { counts: { label: string; count: number }[]; required: string[]; done: number; total: number } | null {
  const groups = REVIEW_GROUPS.filter(g => text.includes(g)).length
  if (groups < 3 && !/어떤 항목을 수정할까요/.test(text)) return null
  const lines = text.split('\n')
  const count = (label: string) => lines.filter(l => new RegExp(`(^|[\\s·(\\[|])${label}([\\s·)\\]|:]|$)`).test(l) && /^\s*([-*]|\d+[.)]|\|)/.test(l)).length
  const counts = ['필수', '권장', '참고'].map(label => ({ label, count: count(label) }))
  const required = lines.filter(l => /필수/.test(l) && /^\s*([-*]|\d+[.)]|\|)/.test(l)).map(l => l.replace(/^\s*([-*]|\d+[.)])\s*/, '').replace(/\*\*/g, '').trim())
  const total = (text.match(/^\s*[-*]\s+\[[ xX]\]/gm) ?? []).length
  const done = (text.match(/^\s*[-*]\s+\[[xX]\]/gm) ?? []).length
  return { counts, required, done, total }
}

function BlogReviewCard({ ui, r, width = 80 }: { ui: Ui; r: NonNullable<ReturnType<typeof blogReviewSummary>>; width?: number }) {
  const { Box, Text } = ui
  const must = r.counts.find(c => c.label === '필수')?.count ?? 0
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={must > 0 ? 'error' : 'success'} paddingX={1} marginTop={1}>
      <Box flexDirection="row" columnGap={2}>
        <Text bold>🔍 블로그 리뷰 결과</Text>
        {r.counts.map(c => (
          <Text key={c.label} bold color={c.count === 0 ? 'success' : c.label === '필수' ? 'error' : c.label === '권장' ? 'warning' : 'subtle'}>{`${c.label} ${c.count}`}</Text>
        ))}
        {r.total > 0 && <Text color={r.done === r.total ? 'success' : 'warning'}>{`☑ ${r.done}/${r.total}`}</Text>}
      </Box>
      {r.required.length > 0 && <CardRule ui={ui} width={width - 4} />}
      {r.required.map((x, i) => (
        <Text key={String(i)} color="error" wrap="wrap">{`• ${x}`}</Text>
      ))}
    </Box>
  )
}

/** 선택 대기 줄이 있거나 새로고침 중일 때만 프레임을 넘겨 다시 그린다(새로고침은 금방 끝나 Orca 입력 대기 판정을 막지 않는다). */
async function animate($: Dollar): Promise<void> {
  if ((await read($, waiting)) || (await read($, refreshBusy))) await update($, tick, n => (n + 1) % 1000)
}

/** [🔄]: 바로 진행 중 표시 → 다시 읽고 → 결과 안내. 이미 돌고 있으면 또 돌리지 않는다. */
async function manualRefresh($: EngineInterface): Promise<void> {
  if (await read($, refreshBusy)) return
  await update($, refreshBusy, () => true)
  // 결과 알림은 띄우지 않는다(표가 다시 그려진다)
  try {
    await refresh($, true)
  } catch {
    // 읽지 못하면 이전 표를 그대로 둔다
  } finally {
    await update($, refreshBusy, () => false)
  }
}

/** 이 세션이 이 mod 가 동작할 세션인지(session.start 가 정한다) */
let isActive = false
let recovered = false

/** 모듈을 다시 불러오면(파일 수정) 모듈 변수는 비고 session.start 는 다시 오지 않으므로, 처음 쓸 때 세션 폴더로 다시 정한다. */
async function recover($: EngineInterface): Promise<void> {
  if (isActive || recovered) return
  recovered = true
  const home = (await $.env.get('HOME')) ?? ''
  root = `${home}/Documents/johny-dev`
  const cwd = await $.session.cwd()
  isActive = cwd === root || cwd.startsWith(`${root}/`)
}

/**
 * 주기 조회·애니메이션 타이머. session.start 가 걸고, 모듈을 다시 불러온 세션(이번 로드에서 session.start 가 돌지 않음)은
 * 처음 그리거나 명령·도구를 실행할 때 한 번 건다. 두 번 걸리지 않게 이 로드에서 걸었는지 기억한다.
 */
let timers: Timer[] = []
let timersStarted = false

function stopTimers(): void {
  for (const t of timers) t.cancel()
  timers = []
  timersStarted = false
}

/** 이 세션이 이 mod 의 세션인데 이번 로드에서 타이머가 없으면 건다 */
function ensureTimers($: EngineInterface): void {
  if (!timersStarted && isActive) startTimers($)
}

/** 글을 고쳤으면 다음 조회 때 폴리싱 스캔도 함께 돌린다 */
let polishDue = false

function startTimers($: EngineInterface): void {
  stopTimers()
  timersStarted = true
  timers.push(
    $.clock.every(FAST_MS, () => {
      // 글을 고쳤거나 마지막 폴리싱 스캔이 2분 지났으면 이번에 함께 스캔한다
      void read($, ready).then(r => {
        const withPolish = polishDue || !r || Date.now() - r.polishAt >= POLISH_MS
        polishDue = false
        void refresh($, withPolish)
      })
    }),
  )
  timers.push(
    $.clock.every(FRAME_MS, () => void animate($)),
  )
}

/** 지금 세션이 이 mod 가 동작할 세션인지: 모듈을 다시 불러왔으면 세션 폴더로 다시 판단한다. 판단할 수 없으면 false */
async function isActiveNow($: Parameters<typeof recover>[0]): Promise<boolean> {
  try {
    await recover($)
  } catch {
    return false
  }
  return isActive
}

/** 그린 결과의 카드마다 제목 줄 오른쪽에 복사 버튼을 붙인다(누르면 카드 글 전체를 그 화면 클립보드로). */
async function withCopy($: Dollar, e: unknown, out: unknown): Promise<any> {
  try {
    const copied = await read($, copiedCard)
    return withCopyButtons(
      $.ui.resolve(e as never),
      out,
      (text, surface) => {
        const key = keyOf(text)
        // 결과를 버튼 글자(잠깐)와 알림으로 보인다
        void $.ui
          .copy({ text, ...(surface ? { surface } : {}) } as never)
          .then(async r => {
            await update($, copiedCard, () => ({ key, ok: Boolean(r.isCopied) }))
            $.ui.toast(r.isCopied ? `⧉ 카드 글을 복사했습니다 (${text.split('\n').length}줄)` : `복사하지 못했습니다: ${r.reason ?? '알 수 없음'}`)
            $.clock.after(COPIED_MS, () => void update($, copiedCard, c => (c?.key === key ? null : c)))
          })
          .catch(err => $.ui.toast(`복사하지 못했습니다: ${String(err)}`))
      },
      copied,
    )
  } catch {
    return out
  }
}

export const register: Register = on => {

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const home = (await $.env.get('HOME')) ?? ''
    root = `${home}/Documents/johny-dev`
    isActive = e.cwd === root || e.cwd.startsWith(`${root}/`)
    await update($, active, () => isActive)
    stopTimers()
    if (!isActive) return result
    await update($, waiting, () => '')
    await $.command.register({
      name: STATUS_COMMAND,
      description: '커밋 준비(피드백·폴리싱·rule-sync 승인·gh 계정·변경된 파일)를 대화창에 출력한다. --pin 이면 입력창 위 고정, --off 해제',
      argumentHint: '[--pin|--off|--help]',
    })
    void refresh($, true)
    startTimers($)
    return result
  })

  // 자기 레포 세션이 아니면 다음 mod 에 넘긴다. 실행하면 [✖️] 로 숨긴 커밋 준비 표도 다시 보인다
  on('command.run', { command: STATUS_COMMAND }, async ($, e, next) => {
    await recover($)
    ensureTimers($)
    if (!(isActive || (await isActiveNow($)))) return next(e)
    await update($, bandHidden, () => false)
    return runStatus(STATUS_COMMAND, STATUS_WHAT, e.args, {
      setPinned: async isOn => void (await update($, pin, () => (isOn ? 'ready' : ''))),
      refresh: () => refresh($, true),
      summary: () => statusSummary($),
      ask: (question, options) => $.ui.ask(question, options),
    })
  })

  on('tool.call', async ($, e, next) => {
    await recover($)
    ensureTimers($)
    if (!isActive) return next(e)
    if (e.tool === 'AskUserQuestion' || e.tool === 'ExitPlanMode') {
      const what = e.tool === 'ExitPlanMode' ? '계획 승인 대기' : '선택 대기'
      await update($, waiting, () => what)
      void $.ui.notify(`⏸ ${what}: Claude 가 답을 기다립니다`)
      try {
        return await next(e)
      } finally {
        await update($, waiting, () => '')
      }
    }
    const ran = await next(e)
    if (e.tool === 'Agent' && ran.deny === undefined) {
      // 백그라운드로 띄운 호출의 결과는 시작 안내라서 끝난 결과(completed)만 본다. 백그라운드 결과는 agent.report 가 붙인다
      const status = (ran.result as { status?: string } | undefined)?.status
      if (status === undefined || status === 'completed') await saveAgentResult($, { toolUseId: e.tool_use_id, type: e.subagent_type ?? 'agent', description: e.description }, ran.text ?? '')
    }
    if (ran.deny === undefined && !ran.isError && (e.tool === 'Write' || e.tool === 'Read' || e.tool === 'Edit' || e.tool === 'Bash')) {
      const readText = e.tool === 'Read' ? (ran.result as { file?: { content?: unknown } } | undefined)?.file?.content : undefined
      const found = await draftsFromToolCall({ ...(e as unknown as Record<string, unknown>), tool: e.tool, readText: typeof readText === 'string' ? readText : undefined }, p => $.fs.read(p), (await $.env.get('HOME')) ?? '')
      for (const d of found) {
        const one: DraftDoc = { ...d, toolUseId: e.tool_use_id, at: await $.clock.now() }
        await update($, docs, list => addDraft(list, one))
      }
    }
    const path = e.tool === 'Edit' || e.tool === 'Write' ? e.file_path : ''
    const command = e.tool === 'Bash' ? e.command : ''
    if (/\/(blog|static\/diagrams)\//.test(path) || /scan-polishing\.py --allow/.test(command)) polishDue = true
    if (/feedback\.py|approve\.sh|git\s+(commit|push|add|checkout|restore|stash)|gh\s+auth\s+switch/.test(command)) {
      const withPolish = polishDue
      polishDue = false
      void refresh($, withPolish)
    }
    return ran
  })


  // 상태판·자동화 패널·상태 출력에는 복사 버튼을 붙이지 않는다
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // 이 mod 가 생기기 전부터 열려 있던 세션처럼 session.start 가 이 판정을 남기지 못했으면 세션 폴더로 다시 판단한다
    if (!((await read($, active)) || (await isActiveNow($))) || e.props.hasSurvey) return next(e)
    ensureTimers($)
    const r = await read($, ready)
    const wait = await read($, waiting)
    const frame = await read($, tick)
    const isPinned = (await read($, pin)) !== ''
    const asking = Boolean(r) && needsApproval(r as Readiness)
    // 고정했으면 늘, 아니면 변경·미처리·승인이 남았을 때 저절로 보인다([✖️] 로 숨기면 그 세션에서는 안 보인다)
    const auto = Boolean(r) && (asking || (r?.changed.length ?? 0) > 0 || (r?.pending ?? 0) > 0) && !(await read($, bandHidden))
    const show = isPinned || auto
    if (!show && !wait) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    return (
      <Box flexDirection="column" gap={1} marginTop={1}>
        {wait && (
          <Text color="warning" bold wrap="truncate-end">
            {`${SPINNER[frame % SPINNER.length] ?? ''} ⏸️ ${wait}  Claude 가 답을 기다립니다`}
          </Text>
        )}
        {show && (
          <ReadyBox
            ui={ui}
            r={r}
            screen={Math.max(40, e.props.bodyColumns)}
            frame={frame}
            busy={await read($, refreshBusy)}
            onRefresh={() => void manualRefresh($)}
            onClose={() => void (isPinned ? update($, pin, () => '') : update($, bandHidden, () => true))}
          />
        )}
      </Box>
    )
  })

  // /commit-status 를 --pin 없이 실행한 결과 자리에 테두리 표로 그린다(상태가 바뀌면 다시 그림)
  // 상태판·자동화 패널·상태 출력에는 복사 버튼을 붙이지 않는다
  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    if (e.props.command !== STATUS_COMMAND || e.props.isErrored || !isPrintedOutput(e.props.text)) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    return (
      <Box marginY={1}>
        <ReadyBox ui={ui} r={await read($, ready)} screen={Math.max(40, (e.viewport?.columns ?? 120) - 2)} frame={await read($, tick)} busy={await read($, refreshBusy)} onRefresh={() => void manualRefresh($)} />
      </Box>
    )
  })

  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (isActive && r.agentId) {
      const one: SpawnedAgent = { agentId: r.agentId, toolUseId: e.tool_use_id, type: e.subagentType, description: e.description }
      await update($, spawned, list => [...list.filter(a => a.agentId !== one.agentId), one].slice(-50))
    }
    return r
  })

  on('agent.report', async ($, e, next) => {
    const out = await next(e)
    if (!isActive || e.status !== 'completed') return out
    const a = (await read($, spawned)).find(x => x.agentId === e.agentId)
    if (a) await saveAgentResult($, { toolUseId: a.toolUseId, type: a.type, description: a.description ?? '' }, e.text)
    return out
  })

  // 리뷰 형식이 아닌 하위 에이전트 결과와 초안을 그 실행 기록 아래 카드로 보여 준다
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => await withCopy($, e, await (async () => {
    const isMcp = e.props.tool.startsWith('mcp__') || e.props.tool === 'SendMessage'
    const blocked = blockedReason(e.props.isErrored, e.props.output)
    if (!/^(Agent|Write|Read|Edit|MultiEdit|Bash|ReportFindings)$/.test(e.props.tool) && !isMcp && !blocked) return next(e)
    // 실행 전(권한 확인 중)에도 보낼 글을 볼 수 있게 Bash·MCP 의 초안은 실행 중에도 그린다
    if ((e.props.isRunning && !(e.props.tool === 'Bash' || isMcp)) || !(await read($, active))) return next(e)
    const id = e.props.tool_use_id
    const r = e.props.tool === 'Agent' ? (await read($, agentResults)).find(x => x.toolUseId === id) : undefined
    const ds = e.props.tool === 'Agent' ? [] : (await read($, docs)).filter(x => x.toolUseId === id)
    const command = (e.props.input as { command?: unknown } | undefined)?.command
    const ledger = e.props.tool === 'Bash' && typeof command === 'string' ? ruleSyncCommandOf(command) : null
    const out = e.props.output as { stdout?: unknown; stderr?: unknown } | string | undefined
    const output = typeof out === 'string' ? out : `${typeof out?.stdout === 'string' ? out.stdout : ''}\n${typeof out?.stderr === 'string' ? out.stderr : ''}`
    const stdout = typeof out === 'string' ? out : typeof out?.stdout === 'string' ? out.stdout : ''
    const findings = e.props.tool === 'ReportFindings' ? parseFindings(e.props.input) : null
    const answers = isMcp
      ? [inputDraft(e.props.tool, e.props.input)].filter(x => x !== null)
      : typeof command === 'string' && e.props.tool === 'Bash'
        ? await bashDrafts(command, e.props.isRunning ? '' : stdout, p => $.fs.read(p), (await $.env.get('HOME')) ?? '')
        : []
    const scan = e.props.tool === 'Bash' && !e.props.isRunning && typeof command === 'string' ? polishScanDraft(command, stdout) : null
    if (scan) answers.push(scan)
    if (!r && ds.length === 0 && !ledger && answers.length === 0 && !findings && !blocked) return next(e)
    // 대응표 카드에는 승인 대상인 지금 변경된 파일도 함께 보인다(승인 도장이 파일 상태도 남긴다)
    const changedNow = ledger === 'table' ? ((await read($, ready))?.changed ?? []).map(c => ({ path: c.path, status: c.status })) : []
    const ui = $.ui.resolve(e)
    const { Box } = ui
    const width = Math.max(40, (e.viewport?.columns ?? 100) - 4)
    const row = await next(e)
    return (
      <Box flexDirection="column">
        {row}
        {r && <AgentResultCard ui={ui} r={r} width={width} />}
        {blocked && <BlockedCard ui={ui} reason={blocked} />}
        {findings && <FindingsCard ui={ui} level={findings.level} findings={findings.findings} width={width} />}
        {ledger && !e.props.isRunning && <RuleSyncCard ui={ui} kind={ledger} output={output} isErrored={e.props.isErrored} width={width} files={ledger === 'table' ? changedNow : []} />}
        {answers.map((d, i) => (
          <AnswerDraftCard key={`answer-${String(i)}`} ui={ui} d={d} width={width} />
        ))}
        {ds.map(d => (
          <DraftCard key={d.path || d.toolUseId} ui={ui} d={d} width={width} />
        ))}
      </Box>
    )
  })()))

  // 읽기·짧은 명령이 한 줄로 접히는 묶음 가운데 카드가 붙을 호출이 있으면 묶음을 펼친다
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => await withCopy($, e, await (async () => {
    if (e.props.isExpanded || !(await read($, active))) return next(e)
    if (!e.props.calls.some(c => callNeedsCard(c.tool, c.input, /scan-polishing\.py/))) return next(e)
    return next({ ...e, props: { ...e.props, isExpanded: true } })
  })()))

  // Claude 본문 코드 블록·인용의 커밋 메시지·초안을 본문 아래 카드로 덧붙인다(본문은 엔진 그림 그대로)
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => await withCopy($, e, await (async () => {
    if (e.props.isSummary || !(await read($, active))) return next(e)
    const found = parseAnswerDrafts(e.props.text)
    const review = blogReviewSummary(e.props.text)
    if (found.length === 0 && !review) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    const width = Math.max(40, (e.viewport?.columns ?? 100) - 4)
    const row = await next(e)
    return (
      <Box flexDirection="column">
        {row}
        {review && <BlogReviewCard ui={ui} r={review} width={width} />}
        {found.map((x, i) => (
          <AnswerDraftCard key={String(i)} ui={ui} d={x} width={width} />
        ))}
      </Box>
    )
  })()))

  // 하위 에이전트·teammate·다른 세션이 보낸 메시지는 접힌 한 줄 대신 본문을 펼친 카드로 그린다. 펼친 화면(ctrl+o)은 엔진 그대로 둔다
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => await withCopy($, e, await (async () => {
    if (e.props.isExpanded || !(await read($, active))) return next(e)
    if (!e.props.from && !e.props.text.includes('<cross-session-message')) return next(e)
    const m = parseIncoming(e.props.text, e.props.from?.name ?? '', e.props.origin.kind)
    if (m.lines.length === 0) return next(e)
    const ui = $.ui.resolve(e)
    const width = Math.max(40, (e.viewport?.columns ?? 100) - 4)
    const card = <IncomingCard ui={ui} icon={m.icon} from={m.from} text={m.lines.join('\n')} more={m.more} width={width} />
    // 메시지에 작업용 경로의 초안 파일이 나오면 읽어 바로 아래에 붙인다
    const found = await draftsFromText(e.props.text, p => $.fs.read(p), (await $.env.get('HOME')) ?? '')
    if (found.length === 0) return card
    const { Box } = ui
    return (
      <Box flexDirection="column">
        {card}
        {found.map(d => (
          <DraftCard key={d.path} ui={ui} d={d} width={width} />
        ))}
      </Box>
    )
  })()))
}
