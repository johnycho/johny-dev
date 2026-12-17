// blog-progress: johny-dev 커밋 준비 상태를 보여 준다.
//   - 입력창 위 표: 미처리 피드백·폴리싱 지적·rule-sync 승인·gh 계정·바뀐 파일 (바뀐 것이 있거나 고정했을 때)
//   - /board [ready,files,feedback] [--pin|--off|--help]: 커밋 준비·바뀐 파일·미처리 피드백을 골라 대화창에 출력하거나 입력창 위에 고정
//   - 선택지 질문·계획 승인 창이 떠 있는 동안 대기 줄과 운영체제 알림
//   - rule-sync 승인만 남으면 대응표 카드(승인은 Claude 가 approve.sh 를 단독 실행해 guard-approval 확인 창으로 받는다)
// 커밋 훅(require-rule-sync·require-polishing·check-git-account)이 검사하는 것을 커밋 전에 미리 보여 줄 뿐, 아무것도 바꾸지 않는다.
//   - 작업용 경로의 초안(작업 지시서·커밋 메시지·Jira·Confluence·메시지·마크다운)을 실행 기록 아래 카드로
//   - 받은 메시지(하위 에이전트·다른 세션)를 접힌 한 줄 대신 펼친 카드로, 리뷰 형식이 아닌 하위 에이전트 결과는 실행 기록 아래 카드로
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, Timer } from 'claude-code'

import type { AgentResult, ApprovalRow, ChangedFile, PendingFeedback, Readiness, SpawnedAgent } from '../types'
import { printedSections, runBoard, sectionsOf } from './board'
import type { BoardSpec } from './board'
import { AnswerDraftCard, BlockedCard, DraftCard, addDraft, bashDrafts, blockedReason, callNeedsCard, draftsFromText, draftsFromToolCall, inputDraft, parseAnswerDrafts } from './drafts'
import type { AnswerDraft, DraftDoc } from './drafts'
import { AgentResultCard, FindingsCard, IncomingCard, parseAgentResult, parseFindings, parseIncoming } from './messages'
import { BoardHeader, collapseHint, refreshToast } from './header'
import { LedgerRows, RuleSyncCard, ruleSyncCommandOf } from './rulesync'
import { EMPTY, Table, linesOf } from './table'
import type { Cell, Col, Part, Ui } from './table'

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
/** /board --pin 으로 고정한 절(쉼표로 이음), 없으면 빈 문자열 */
const pin = atom({ plugin: 'blog-progress', key: 'pin' } as const, '')
// [↻ 새로고침] 을 누른 뒤 다시 읽는 중인지, 마지막으로 다 읽은 시각(ms)
const refreshBusy = atom({ plugin: 'blog-progress', key: 'refreshBusy' } as const, false)
const refreshedAt = atom({ plugin: 'blog-progress', key: 'refreshedAt' } as const, 0)

/** 새로고침한 시각(`HH:MM:SS`), 아직이면 빈 문자열 */
const stampOf = (ms: number) => (ms ? new Date(ms).toTimeString().slice(0, 8) : '')
// 리뷰 형식이 아닌 하위 에이전트 결과(실행 기록 아래 카드)와, 백그라운드 결과를 원래 실행 기록에 붙이려고 둔 하위 에이전트 id → tool_use_id
const agentResults = atom({ plugin: 'blog-progress', key: 'agentResults' } as const, [] as AgentResult[], { shape: 'agentResults-1' })
const spawned = atom({ plugin: 'blog-progress', key: 'spawned' } as const, [] as SpawnedAgent[])
// 작업용 경로의 초안(작업 지시서·커밋 메시지·Jira·Confluence·메시지·마크다운). 같은 파일은 최신 것만
const docs = atom({ plugin: 'blog-progress', key: 'docs' } as const, [] as DraftDoc[], { shape: 'docs-1' })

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
  { title: '바뀐 파일', width: 10, min: 8, drop: 3 },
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

function timeOf(ms?: number): string {
  return ms ? new Date(ms).toTimeString().slice(0, 5) : '--:--'
}

function ApprovalCard({ ui, r, avail }: { ui: Ui; r: Readiness; avail: number }) {
  const { Box, Text } = ui
  const stale = r.ruleSyncReasons.some(x => x.includes('승인 뒤 파일이 바뀜'))
  return (
    <Box flexDirection="column" gap={1} borderStyle="round" borderColor="warning" paddingX={1} width={avail}>
      <Text bold color="warning">
        {stale ? '✍️ rule-sync 다시 승인 필요 (승인 뒤 파일이 바뀜)' : `✍️ rule-sync 승인 필요 · 처리 결과 ${r.toApprove.length}건`}
      </Text>
      {r.toApprove.length > 0 && <LedgerRows ui={ui} rows={r.toApprove} width={avail - 4} />}
      <Text color="subtle" wrap="wrap">
        Claude 가 저장소 최상위에서 approve.sh 를 단독으로 실행하면 확인 창이 뜹니다(Orca 입력 대기 중). 대응표가 맞으면 허용하세요.
      </Text>
    </Box>
  )
}

function BlogView({ ui, r, sections, avail, onRefresh, onClose, busy, updatedAt }: { ui: Ui; r: Readiness | null; sections: BoardSection[]; avail: number; onRefresh: () => void; onClose?: () => void; busy?: boolean; updatedAt?: string }) {
  const { Box, Text } = ui
  const inner = avail - 4
  const Section = ({ title, children, color = 'claude' }: { title: string; children?: RenderChildren; color?: string }) => (
    <Box flexDirection="column">
      <Text bold color={color}>
        {title}
      </Text>
      <Box flexDirection="column" marginTop={1}>
        {children}
      </Box>
    </Box>
  )
  return (
    <Box flexDirection="column" gap={1} borderStyle="round" borderColor="claude" paddingX={1} width={avail}>
      <BoardHeader ui={ui} title={`📝 johny-dev 커밋 준비${r && isReady(r) ? '  ·  ✅ 커밋 가능' : ''}`} inner={inner} onRefresh={onRefresh} onClose={onClose} busy={busy} updatedAt={updatedAt} />
      {!r ? (
        <Text color="subtle">읽는 중…</Text>
      ) : (
        <Box flexDirection="column" gap={1}>
          {sections.includes('ready') && (
          <Section title="🚦 커밋 준비">
            <Table ui={ui} avail={inner} cols={READY_COLS} rows={[readinessRow(r)]} />
            {r.ruleSyncReasons.slice(0, 4).map(x => (
              <Text key={x} color="subtle" wrap="truncate-end">
                {`  · ${x}`}
              </Text>
            ))}
          </Section>
          )}
          {sections.includes('files') && (
          <Section title="📄 바뀐 파일">
            {r.changed.length === 0 ? (
              <Text color="subtle">없음</Text>
            ) : (
              <Table
                ui={ui}
                avail={inner}
                cols={[
                  { title: '파일', width: 40, min: 16 },
                  { title: '상태', width: 9, min: 6, drop: 1 },
                  { title: '폴리싱', width: 10, min: 7 },
                ]}
                rows={r.changed.slice(0, 15).map(c => [
                  { text: c.path },
                  { text: c.status, color: 'subtle' },
                  c.polish > 0 ? { text: `✏️ ${c.polish}`, color: 'warning', bold: true } : /\.(mdx|html)$/.test(c.path) ? { text: '✅ 0', color: 'success' } : EMPTY,
                ])}
              />
            )}
          </Section>
          )}
          {sections.includes('feedback') && needsApproval(r) && <ApprovalCard ui={ui} r={r} avail={inner} />}
          {sections.includes('feedback') && (
          <Section title="💬 미처리 피드백" color={r.pending > 0 ? 'warning' : 'claude'}>
            {r.pendingItems.length === 0 ? (
              <Text color="subtle">없음</Text>
            ) : (
              <Table
                ui={ui}
                avail={inner}
                cols={[
                  { title: 'ID', width: 7, min: 6 },
                  { title: '시각', width: 12, min: 11, drop: 1 },
                  { title: '내용', width: 50, min: 16 },
                ]}
                rows={r.pendingItems.slice(0, 10).map(p => [{ text: p.id, bold: true }, { text: p.ts, color: 'subtle' }, { text: p.text }])}
              />
            )}
          </Section>
          )}
          <Text color="subtle" wrap="wrap">
            {`${onClose && collapseHint(inner) ? `${collapseHint(inner)}\n` : ''}범례  ✅ 충족·확인됨  💬 미처리 피드백 수  ✏️ 다듬을 곳 수(폴리싱)  ✍️ rule-sync 승인 필요(다시: 승인 뒤 파일이 바뀜)  🔑 gh 계정 전환 필요  📝 바뀐 파일    🕒 상태 ${timeOf(r.readAt)} · 폴리싱 스캔 ${timeOf(r.polishAt)}`}
          </Text>
        </Box>
      )}
    </Box>
  )
}

export const BOARD_SECTIONS = ['ready', 'files', 'feedback'] as const
export type BoardSection = (typeof BOARD_SECTIONS)[number]

export const BOARD: BoardSpec<BoardSection> = {
  order: BOARD_SECTIONS,
  aliases: {
    ready: 'ready', 준비: 'ready', commit: 'ready', 커밋: 'ready',
    files: 'files', file: 'files', 파일: 'files',
    feedback: 'feedback', 피드백: 'feedback', approval: 'feedback', 승인: 'feedback',
  },
  names: { ready: '커밋 준비', files: '바뀐 파일', feedback: '미처리 피드백' },
  choices: {
    ready: '커밋 준비 (피드백·폴리싱·승인·계정)',
    files: '바뀐 파일 (파일별 폴리싱 지적)',
    feedback: '미처리 피드백 (rule-sync 승인 대응표 포함)',
  },
  legend: '`ready`(준비) 피드백·폴리싱·승인·계정 · `files`(파일) 바뀐 파일·폴리싱 지적 · `feedback`(피드백) 미처리 피드백·승인 대응표',
}

/** /board 의 기록용 요약(마크다운). 화면에는 CommandOutput·AbovePrompt 훅이 표를 그린다. */
async function summary($: Dollar, sections: BoardSection[]): Promise<string> {
  const r = await read($, ready)
  if (!r) return '읽는 중입니다.'
  const plain = (c: Cell) => linesOf(c).map(l => l.map(p => p.text).join('')).join(' / ')
  const out: string[] = []
  if (sections.includes('ready')) out.push('| 피드백 | 폴리싱 | 승인 | 계정 | 바뀐 파일 |', '|---|---|---|---|---|', `| ${readinessRow(r).map(plain).join(' | ')} |`, '')
  if (sections.includes('files')) out.push(r.changed.length === 0 ? '바뀐 파일 없음' : r.changed.map(c => `- ${c.path} (${c.status})${c.polish > 0 ? ` 폴리싱 ${c.polish}건` : ''}`).join('\n'), '')
  if (sections.includes('feedback')) out.push(r.pendingItems.length === 0 ? '미처리 피드백 없음' : r.pendingItems.map(p => `- ${p.id} ${p.text}`).join('\n'))
  return out.join('\n').trim()
}

// ---------------------------------------------------------------- 등록

function inside(cwd: string, root: string): boolean {
  return cwd === root || cwd.startsWith(`${root}/`)
}

/** 이 세션이 이 mod 가 동작할 폴더에서 열렸는지 */
async function isActiveSession($: EngineInterface): Promise<boolean> {
  return inside(await $.session.cwd(), `${(await $.env.get('HOME')) ?? ''}/Documents/johny-dev`)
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
  return { kind: 'markdown', icon: '✏️', label: `폴리싱 스캔 · 총 ${total}건`, repo: '', base: '', files: [], title: '', body: md, trailers: [] }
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

function BlogReviewCard({ ui, r }: { ui: Ui; r: NonNullable<ReturnType<typeof blogReviewSummary>> }) {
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
      {r.required.map((x, i) => (
        <Text key={String(i)} color="error" wrap="wrap">{`• ${x}`}</Text>
      ))}
    </Box>
  )
}

/** [↻ 새로고침]: 바로 진행 중 표시 → 다시 읽고 → 시각 기록·결과 안내. 이미 돌고 있으면 또 돌리지 않는다. */
async function manualRefresh($: EngineInterface): Promise<void> {
  if (await read($, refreshBusy)) return
  await update($, refreshBusy, () => true)
  let error: unknown
  try {
    await refresh($, true)
    const r = await read($, ready)
    if (!r) throw new Error('상태를 읽지 못했습니다')
    const now = await $.clock.now()
    await update($, refreshedAt, () => now)
  } catch (err) {
    error = err ?? 'unknown'
  } finally {
    await update($, refreshBusy, () => false)
  }
  void $.ui.toast(refreshToast(error))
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
    $.clock.every(FRAME_MS, () => {
      void read($, waiting).then(w => (w ? update($, tick, n => (n + 1) % 1000) : undefined))
    }),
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
      name: 'board',
      description: 'johny-dev 커밋 준비 보드를 대화창에 출력한다: ready·files·feedback 을 쉼표로 골라, --pin 이면 입력창 위 고정, --off 해제',
      argumentHint: '[ready,files,feedback] [--pin|--off|--help]',
    })
    void refresh($, true)
    startTimers($)
    return result
  })

  // 세 mod 가 같은 이름(/board)을 쓰므로, 자기 레포 세션이 아니면 다음 mod 에 넘긴다.
  // 다시 불러온 직후 session.start 가 끝나기 전이면 isActive 가 비어 있어 세션 폴더로 직접 판단한다.
  on('command.run', { command: 'board' }, async ($, e, next) => {
    await recover($)
    ensureTimers($)
    return !(isActive || (await isActiveSession($))) ? next(e) : runBoard($, BOARD, e.args, {
      getPin: () => read($, pin),
      setPin: async p => void (await update($, pin, () => p)),
      refresh: () => refresh($, true),
      summary: sections => summary($, sections),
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


  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // 이 mod 가 생기기 전부터 열려 있던 세션처럼 session.start 가 이 판정을 남기지 못했으면 세션 폴더로 다시 판단한다
    if (!((await read($, active)) || (await isActiveNow($))) || e.props.hasSurvey) return next(e)
    ensureTimers($)
    const r = await read($, ready)
    const wait = await read($, waiting)
    const pinnedSections = sectionsOf(BOARD, await read($, pin))
    const isPinned = pinnedSections.length > 0
    const frame = await read($, tick)
    const asking = Boolean(r) && needsApproval(r as Readiness)
    // 고정했으면 아직 읽기 전(r 없음)이어도 보드를 그린다(읽는 중 표시)
    const show = isPinned || (Boolean(r) && (asking || (r?.changed.length ?? 0) > 0 || (r?.pending ?? 0) > 0))
    if (!show && !wait) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const outer = Math.max(40, e.props.bodyColumns)
    return (
      <Box flexDirection="column" gap={1} marginTop={1}>
        {wait && (
          <Text color="warning" bold wrap="truncate-end">
            {`${SPINNER[frame % SPINNER.length] ?? ''} ⏸️ ${wait} · Claude 가 답을 기다립니다`}
          </Text>
        )}
        {show && r && asking && !isPinned && (
          <ApprovalCard ui={ui} r={r} avail={outer} />
        )}
        {show && isPinned && (
          <BlogView
            ui={ui}
            r={r}
            sections={pinnedSections}
            avail={outer}
            onRefresh={() => void manualRefresh($)} busy={await read($, refreshBusy)} updatedAt={stampOf(await read($, refreshedAt))}
            onClose={() => void update($, pin, () => '')}
          />
        )}
        {show && r && !isPinned && (
          <Box flexDirection="column" gap={1} borderStyle="round" borderColor={isReady(r) ? 'success' : 'claude'} paddingX={1} width={outer}>
            <BoardHeader ui={ui} title={isReady(r) ? '🚦 커밋 준비  ·  ✅ 커밋 가능' : '🚦 커밋 준비'} inner={outer - 4} onRefresh={() => void manualRefresh($)} busy={await read($, refreshBusy)} updatedAt={stampOf(await read($, refreshedAt))} />
            <Table ui={ui} avail={outer - 4} cols={READY_COLS} rows={[readinessRow(r)]} />
          </Box>
        )}
      </Box>
    )
  })

  // /board 결과 자리에 테두리 표로 그린다(상태가 바뀌면 다시 그림)
  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    const sections = e.props.command === 'board' && !e.props.isErrored ? printedSections(BOARD, e.props.text) : []
    if (sections.length === 0) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    return (
      <Box marginY={1}>
        <BlogView
          ui={ui}
          r={await read($, ready)}
          sections={sections}
          avail={Math.max(40, (e.viewport?.columns ?? 120) - 2)}
          onRefresh={() => void manualRefresh($)} busy={await read($, refreshBusy)} updatedAt={stampOf(await read($, refreshedAt))}
        />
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
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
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
        {ledger && !e.props.isRunning && <RuleSyncCard ui={ui} kind={ledger} output={output} isErrored={e.props.isErrored} width={width} />}
        {answers.map((d, i) => (
          <AnswerDraftCard key={`answer-${String(i)}`} ui={ui} d={d} width={width} />
        ))}
        {ds.map(d => (
          <DraftCard key={d.path || d.toolUseId} ui={ui} d={d} width={width} />
        ))}
      </Box>
    )
  })

  // 읽기·짧은 명령이 한 줄로 접히는 묶음 가운데 카드가 붙을 호출이 있으면 묶음을 펼친다
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (e.props.isExpanded || !(await read($, active))) return next(e)
    if (!e.props.calls.some(c => callNeedsCard(c.tool, c.input, /scan-polishing\.py/))) return next(e)
    return next({ ...e, props: { ...e.props, isExpanded: true } })
  })

  // Claude 본문 코드 블록·인용의 커밋 메시지·초안을 본문 아래 카드로 덧붙인다(본문은 엔진 그림 그대로)
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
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
        {review && <BlogReviewCard ui={ui} r={review} />}
        {found.map((x, i) => (
          <AnswerDraftCard key={String(i)} ui={ui} d={x} width={width} />
        ))}
      </Box>
    )
  })

  // 하위 에이전트·teammate·다른 세션이 보낸 메시지는 접힌 한 줄 대신 본문을 펼친 카드로 그린다. 펼친 화면(ctrl+o)은 엔진 그대로 둔다
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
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
  })
}
