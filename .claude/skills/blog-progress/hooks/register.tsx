// blog-progress: johny-dev 커밋 준비 상태를 보여 준다.
//   - 입력창 위 표: 미처리 피드백·폴리싱 지적·rule-sync 승인·gh 계정·바뀐 파일 (바뀐 것이 있거나 고정했을 때)
//   - /blog [--pin|--off|--help]: 커밋 준비·바뀐 파일·미처리 피드백 표를 대화창에 출력하거나 입력창 위에 고정
//   - 선택지 질문·계획 승인·명령 확인 창이 떠 있는 동안 대기 줄과 운영체제 알림
//   - rule-sync 승인만 남으면 대응표와 [승인] 버튼 카드(누르면 approve.sh 실행 — 사람이 눌러야만 승인된다)
// 커밋 훅(require-rule-sync·require-polishing·check-git-account)이 검사하는 것을 커밋 전에 미리 보여 준다. 바꾸는 것은 사용자가 [승인]을 눌렀을 때의 승인 도장뿐이다.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, Timer } from 'claude-code'
import { CONFIRM_RE, MOD_MARK, RequestCards, decide, isOutside, mirrorWait, orcaRestore, readRequests } from './approvals'
import type { ApprovalRequest } from './approvals'

import type { ApprovalRow, ChangedFile, PendingFeedback, Readiness } from '../types'
import { EMPTY, Table } from './table'
import type { Cell, Col, Part, Ui } from './table'

type Dollar = EngineInterface

const FAST_MS = 30_000
const POLISH_MS = 120_000
const FRAME_MS = 120
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const APPROVAL = '승인 대기: '
const ACCOUNT = 'johnycho'

const ready = atom({ plugin: 'blog-progress', key: 'ready' } as const, null, { shape: 'ready-3' })
const waiting = atom({ plugin: 'blog-progress', key: 'waiting' } as const, '')
const tick = atom({ plugin: 'blog-progress', key: 'tick' } as const, 0)
// 승인 요청 카드(bin/request-approval.sh --title …): 같은 범위의 모든 세션에 [승인]·[거절] 카드를 띄우고 누르면 요청한 세션에 결과를 보낸다
const requests = atom({ plugin: 'blog-progress', key: 'requests' } as const, [] as ApprovalRequest[], { shape: 'req-1' })
const reqMsg = atom({ plugin: 'blog-progress', key: 'reqMsg' } as const, '')
const MOD_NAME = 'blog-progress'
const REQ_SCOPE = 'johny-dev'
const REQ_POLL_MS = 5000
let reqHome = ''
/** 이 mod 범위의 작업 폴더들 — 이 밖의 세션이 요청하면 범위 안 세션 하나가 함께 기다린다 */
let scopeRoots: string[] = []
const pinned = atom({ plugin: 'blog-progress', key: 'pinned' } as const, false)
const approveMsg = atom({ plugin: 'blog-progress', key: 'approveMsg' } as const, '')
const approveDismissed = atom({ plugin: 'blog-progress', key: 'approveDismissed' } as const, '')
const approveNotified = atom({ plugin: 'blog-progress', key: 'approveNotified' } as const, '')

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

/** 확인 창이 묻는 호출을 짧게 적는다. */
export function describeCall(tool: string, input: unknown): string {
  const o = (input ?? {}) as Record<string, unknown>
  if (tool === 'Bash' && typeof o.command === 'string') return o.command.replace(/\s+/g, ' ').slice(0, 80)
  if (typeof o.file_path === 'string') return `${tool} ${o.file_path.split('/').slice(-2).join('/')}`
  return tool.replace(/^mcp__/, '').replace(/__/g, ' ')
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

/** 승인 요청 내용 키: 대응표와 사유가 바뀌면 [나중에]로 접은 카드가 다시 보인다. */
export function approvalKey(r: Pick<Readiness, 'toApprove' | 'ruleSyncReasons'>): string {
  return [...r.toApprove.map(x => `${x.id}:${x.kind}`), ...r.ruleSyncReasons].join('|')
}

/** bin/request-approval.sh 가 남긴 승인 대기 세션 기록(한 줄에 하나)을 읽는다. 하루 지난 기록은 버린다. */
export function parseWaiters(text: string, nowSec: number, withWaiting = true): string[] {
  const ids: string[] = []
  for (const line of text.split('\n')) {
    try {
      const w = JSON.parse(line) as { sessionId?: string; at?: number; wait?: boolean }
      if (!withWaiting && w.wait) continue
      if (w.sessionId && (!w.at || nowSec - w.at < 86_400) && !ids.includes(w.sessionId)) ids.push(w.sessionId)
    } catch {
      // 깨진 줄은 건너뛴다
    }
  }
  return ids
}

// ---------------------------------------------------------------- 조회

let root = ''
let waitersFile = ''

async function run($: Dollar, argv: string[]): Promise<{ code: number; out: string }> {
  const r = await $.process.run(argv, { cwd: root, timeoutMs: 60_000 })
  return { code: r.exitCode, out: `${r.stdout}\n${r.stderr}` }
}

const FEEDBACK = '.ai-agent-common/skills/rule-sync/feedback.py'

async function refresh($: Dollar, withPolish: boolean): Promise<void> {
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
      waiters: (await readWaiters($)).length,
    }
    await update($, ready, () => value)
    // 도장이 찍혀(확인 창 허용·카드 [승인]·직접 실행 무엇이든) 확인을 통과하면 기다리던 세션에 알린다
    if (value.ruleSyncOk && value.waiters > 0) void notifyWaiters($)
    // 승인만 남으면 이 레포 세션 하나(선점)가 approve.sh 를 단독 실행해 확인 창(guard-approval 훅의 ask)을 띄운다 — 카드가 뜬 탭이 Orca 에서 입력 대기 중으로 보이게
    if (needsApproval(value)) {
      void mirrorWait(
        $,
        `stamp-card:${approvalKey(value)}`,
        `✍️ rule-sync 승인 도장 카드가 떠 있습니다(처리 결과 ${value.toApprove.length}건, 대응표는 입력창 위 ✍️ 카드). 저장소 최상위에서 \`bash .ai-agent-common/skills/rule-sync/approve.sh\` 를 다른 명령 없이 단독으로 실행하세요(확인 창이 뜹니다 — 사용자가 허용하면 승인 도장이 찍힙니다). 결과가 나오면 다른 작업은 하지 말고 결과 한 줄만 보고하고 끝내세요.`,
      )
    }
    // 승인만 남으면 운영체제 알림을 한 번 보낸다
    if (needsApproval(value) && (await read($, approveNotified)) !== approvalKey(value)) {
      await update($, approveNotified, () => approvalKey(value))
      void $.ui.notify(`✍️ johny-dev rule-sync 승인 필요: 처리 결과 ${value.toApprove.length}건 — 입력창 위 [승인]`)
    }
  } catch {
    // 조회에 실패하면 이전 값을 그대로 둔다
  }
}

async function readWaiters($: Dollar): Promise<string[]> {
  try {
    return parseWaiters(await $.fs.read(waitersFile), Math.floor((await $.clock.now()) / 1000))
  } catch {
    return []
  }
}

/** 승인을 기다리던 세션에 승인 완료를 알린다: 이 세션이면 프롬프트로, 다른 세션이면 메시지로. */
async function notifyWaiters($: Dollar): Promise<string> {
  const all = await readWaiters($)
  if (all.length === 0) return ''
  // --wait 로 기다리는 세션은 기록이 지워지는 것으로 결과를 받으므로 메시지를 보내지 않는다
  let ids: string[] = []
  try {
    ids = parseWaiters(await $.fs.read(waitersFile), Math.floor((await $.clock.now()) / 1000), false)
  } catch {
    ids = all
  }
  const me = await $.session.id()
  const text = `✅ johny-dev rule-sync 승인 완료(${new Date(await $.clock.now()).toTimeString().slice(0, 5)}). 승인 도장이 찍혔으니 feedback.py check 로 확인하고 커밋을 이어서 진행하세요.`
  const failed: string[] = []
  for (const id of ids) {
    if (id === me) {
      void $.prompt.submit({ text: `${MOD_MARK} ${text}` })
      continue
    }
    const r = await $.session.send({ to: { sessionId: id }, text }).catch(() => ({ isDelivered: false as const, reason: '보내기 실패' }))
    if (!r.isDelivered) failed.push(id.slice(0, 8))
  }
  // 등록 때 표시한 Orca 작업 공간(✍️ 승인 대기)을 되돌린다
  try {
    for (const line of (await $.fs.read(waitersFile)).split('\n').filter(Boolean)) {
      const w = JSON.parse(line) as { orcaPath?: string; prevComment?: string }
      void orcaRestore($, w.orcaPath, w.prevComment)
    }
  } catch {
    // 기록을 못 읽으면 표시만 남는다
  }
  await $.fs.write(waitersFile, '')
  return failed.length === 0 ? ` · 기다리던 세션 ${all.length}개에 알림` : ` · 알림 실패 ${failed.join(', ')}(세션이 닫혔을 수 있음)`
}

/** 사용자가 [승인]을 누르면 approve.sh 를 실행한다. 승인은 사람이 버튼을 눌러야만 일어난다. */
async function approve($: Dollar): Promise<void> {
  await update($, approveMsg, () => '⠹ 승인하는 중…')
  const r = await run($, ['bash', '.ai-agent-common/skills/rule-sync/approve.sh'])
  const lines = r.out.split('\n').map(l => l.trim()).filter(Boolean)
  const notified = r.code === 0 ? await notifyWaiters($) : ''
  await update($, approveMsg, () => (r.code === 0 ? `✅ ${lines.find(l => l.startsWith('승인 완료')) ?? '승인 완료'}${notified}` : `❌ 승인하지 못했습니다: ${lines.slice(0, 3).join(' · ')}`))
  await refresh($, false)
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
  const feedback: Part = r.pending === 0 ? { text: '✅ 0', color: 'success' } : { text: `❗ ${r.pending}건`, color: 'warning', bold: true }
  const polish: Part = r.polishTotal < 0 ? EMPTY : r.polishTotal === 0 ? { text: '✅ 0', color: 'success' } : { text: `❗ ${r.polishTotal}건`, color: 'warning', bold: true }
  const stale = r.ruleSyncReasons.some(x => x.includes('승인 뒤 파일이 바뀜'))
  const approval: Part = r.ruleSyncOk ? { text: '✅ 확인됨', color: 'success' } : stale ? { text: '❗ 다시 승인', color: 'warning', bold: true } : { text: '⏳ 필요', color: 'warning' }
  const account: Part = r.ghAccount === ACCOUNT ? { text: `✅ ${ACCOUNT}`, color: 'success' } : { text: `⏳ ${r.ghAccount || '?'} → ${ACCOUNT}`, color: 'warning' }
  const changed: Part = r.changed.length === 0 ? EMPTY : { text: `📝 ${r.changed.length}개` }
  return [feedback, polish, approval, account, changed]
}

function isReady(r: Readiness): boolean {
  return r.pending === 0 && r.polishTotal === 0 && r.ruleSyncOk && r.ghAccount === ACCOUNT
}

function timeOf(ms?: number): string {
  return ms ? new Date(ms).toTimeString().slice(0, 5) : '--:--'
}

function ApprovalCard({ ui, r, avail, msg, onApprove, onLater }: { ui: Ui; r: Readiness; avail: number; msg: string; onApprove: () => void; onLater?: () => void }) {
  const { Box, Text, Button } = ui
  const stale = r.ruleSyncReasons.some(x => x.includes('승인 뒤 파일이 바뀜'))
  return (
    <Box flexDirection="column" gap={1} borderStyle="round" borderColor="warning" paddingX={1} width={avail}>
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold color="warning">
          {stale ? '✍️ rule-sync 다시 승인 필요 (승인 뒤 파일이 바뀜)' : `✍️ rule-sync 승인 필요 · 처리 결과 ${r.toApprove.length}건`}
        </Text>
        <Box flexDirection="row" columnGap={1}>
          <Button key="approve" label="승인" hotkey="a" onPress={onApprove} />
          {onLater && <Button key="later" label="나중에" hotkey="l" onPress={onLater} />}
        </Box>
      </Box>
      {r.toApprove.length > 0 && (
        <Table
          ui={ui}
          avail={avail - 4}
          cols={[
            { title: 'ID', width: 7, min: 6 },
            { title: '메시지', width: 30, min: 10 },
            { title: '처리', width: 10, min: 8 },
            { title: '근거', width: 34, min: 10, drop: 1 },
          ]}
          rows={r.toApprove.slice(0, 8).map(x => [{ text: x.id, bold: true }, { text: x.message }, { text: x.kind, color: 'claude' }, { text: x.note, color: 'subtle' }])}
        />
      )}
      <Text color="subtle" wrap="wrap">
        대응표가 맞으면 [승인]을 누르세요(입력창 위 줄은 ctrl+x 탭이나 클릭으로 선택한 뒤 a). 승인하면 지금 파일 상태로 도장이 찍히고, 그 뒤에 파일이 바뀌면 다시 승인해야 합니다.
      </Text>
      {r.waiters > 0 && <Text color="claude">{`🔔 승인하면 기다리는 Claude 세션 ${r.waiters}개에 자동으로 알립니다`}</Text>}
      {msg && (
        <Text color={msg.startsWith('❌') ? 'error' : msg.startsWith('✅') ? 'success' : 'suggestion'} bold>
          {msg}
        </Text>
      )}
    </Box>
  )
}

function BlogView({ ui, r, avail, onRefresh, onClose, onApprove, msg }: { ui: Ui; r: Readiness | null; avail: number; onRefresh: () => void; onClose?: () => void; onApprove: () => void; msg: string }) {
  const { Box, Text, Button } = ui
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
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold>{`📝 johny-dev 커밋 준비${r && isReady(r) ? '  ·  ✅ 커밋 가능' : ''}`}</Text>
        <Box flexDirection="row" columnGap={1}>
          <Button key="refresh" label="새로고침" hotkey="r" onPress={onRefresh} />
          {onClose && <Button key="close" label="고정 해제" hotkey="x" onPress={onClose} />}
        </Box>
      </Box>
      {!r ? (
        <Text color="subtle">읽는 중…</Text>
      ) : (
        <Box flexDirection="column" gap={1}>
          <Section title="🚦 커밋 준비">
            <Table ui={ui} avail={inner} cols={READY_COLS} rows={[readinessRow(r)]} />
            {r.ruleSyncReasons.slice(0, 4).map(x => (
              <Text key={x} color="subtle" wrap="truncate-end">
                {`  · ${x}`}
              </Text>
            ))}
          </Section>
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
                  c.polish > 0 ? { text: `❗ ${c.polish}건`, color: 'warning', bold: true } : /\.(mdx|html)$/.test(c.path) ? { text: '✅ 0', color: 'success' } : EMPTY,
                ])}
              />
            )}
          </Section>
          {needsApproval(r) && <ApprovalCard ui={ui} r={r} avail={inner} msg={msg} onApprove={onApprove} />}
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
          <Text color="subtle" wrap="wrap">
            {`범례  ✅ 충족  ⏳ 필요  ❗ 조치 필요  📝 바뀐 파일    🕒 상태 ${timeOf(r.readAt)} · 폴리싱 스캔 ${timeOf(r.polishAt)}`}
          </Text>
        </Box>
      )}
    </Box>
  )
}

const BLOG_USAGE = [
  '| 명령 | 동작 |',
  '|---|---|',
  '| `/blog` | 커밋 준비·바뀐 파일·미처리 피드백 표를 대화창에 출력 |',
  '| `/blog --pin` | 같은 표를 입력창 위에 고정 (계속 보이고 자동 갱신) |',
  '| `/blog --off` | 고정 해제 |',
  '| `/blog --help` | 이 사용법 |',
].join('\n')

const PRINT_HEAD = '📝 johny-dev 커밋 준비'

async function summary($: Dollar): Promise<string> {
  const r = await read($, ready)
  if (!r) return `${PRINT_HEAD}\n\n읽는 중입니다.`
  const cells = readinessRow(r).map(c => ('parts' in c ? c.parts.map(p => p.text).join('') : c.text))
  return [
    PRINT_HEAD,
    '',
    '| 피드백 | 폴리싱 | 승인 | 계정 | 바뀐 파일 |',
    '|---|---|---|---|---|',
    `| ${cells.join(' | ')} |`,
    ...(r.pendingItems.length > 0 ? ['', ...r.pendingItems.map(p => `- ${p.id} ${p.text}`)] : []),
  ].join('\n')
}

// ---------------------------------------------------------------- 등록

async function pollRequests($: EngineInterface): Promise<void> {
  const list = (await readRequests($, reqHome)).filter(r => r.scope === REQ_SCOPE)
  const before = await read($, requests)
  if (list.map(r => r.id).join() !== before.map(r => r.id).join()) await update($, requests, () => list)
  // 요청한 세션이 기다리지 않고 턴을 끝낸 요청: 범위 안이면 요청한 세션이, 범위 밖이면 범위 안 세션 하나가
  // 확인 창(--confirm)을 띄운다 — 카드가 뜬 탭이 Orca 에서 확인 대기로 보이게.
  {
    const me = await $.session.id().catch(() => '')
    for (const r of list.filter(x => !x.wait && (isOutside(x.origin, scopeRoots) || x.sessionId === me))) {
      const script = `${reqHome}/.claude/skills/blog-progress/bin/request-approval.sh`
      void mirrorWait(
        $,
        `confirm:${r.id}`,
        `🙋 승인 요청 카드가 떠 있습니다: ${r.title}. \`bash ${script} --confirm ${r.id}\` 를 셸 제한 시간 600000ms 로 실행해 이 탭에 확인 창을 띄우세요(사용자가 허용하면 승인, 거부하면 거절). 결과가 나오면 다른 작업은 하지 말고 결과 한 줄만 보고하고 끝내세요.`,
      )
    }
  }
  // 범위 밖 세션이 --wait 로 기다리는 요청은 이 범위 세션 하나도 함께 기다리게 한다(그 탭도 작업 중으로 보이게)
  for (const r of list.filter(x => x.wait && isOutside(x.origin, scopeRoots))) {
    const script = `${reqHome}/.claude/skills/blog-progress/bin/request-approval.sh`
    void mirrorWait(
      $,
      r.id,
      `🙋 다른 세션(${(r.origin ?? '').split('/').slice(-2).join('/')})이 이 레포 승인을 기다립니다: ${r.title}. 이 세션에 확인 창을 띄워 사용자 결정을 받습니다. \`bash ${script} --confirm ${r.id}\` 를 셸 제한 시간 600000ms 로 실행하세요(확인 창이 뜹니다 — 사용자가 허용하면 승인, 거부하면 거절). 결과가 나오면 다른 작업은 하지 말고 결과 한 줄만 보고하고 끝내세요(실제 작업은 요청한 세션이 합니다).`,
    )
  }
  // 새 요청은 운영체제 알림으로 한 번 알린다(같은 mod 를 쓰는 세션끼리 $.store 로 겹치지 않게)
  try {
    const notified = ((await $.store.get('notifiedRequests')) as string[] | undefined) ?? []
    const fresh = list.filter(r => !notified.includes(r.id))
    if (fresh.length > 0) {
      await $.store.set('notifiedRequests', [...notified, ...fresh.map(r => r.id)].slice(-200))
      for (const r of fresh) void $.ui.notify(`🙋 승인 요청: ${r.title}`)
    }
  } catch {
    // 저장소를 못 쓰면 알림만 건너뛴다
  }
}

async function onDecide($: EngineInterface, req: ApprovalRequest, ok: boolean, by: string): Promise<void> {
  const m = await decide($, reqHome, req, ok, by)
  await update($, reqMsg, () => m)
  await pollRequests($)
  $.clock.after(15_000, () => void update($, reqMsg, () => ''))
}

/** 확인 창 문구. 결정할 요청이 없으면 빈 글(확인 창을 띄우지 않음). */
async function confirmReason($: EngineInterface, target: string): Promise<string> {
  const req = (await readRequests($, reqHome)).find(r => r.id === target)
  return req ? `🙋 승인 요청: ${req.title} — 허용 = 승인, 거부 = 거절` : ''
}

/** 확인 창의 허용·거부를 승인·거절로 기록하고 요청한 세션(과 cc)에 알린다 */
async function onConfirm($: EngineInterface, target: string, allowed: boolean): Promise<void> {
  const req = (await readRequests($, reqHome)).find(r => r.id === target)
  if (!req) return
  // 확인 창 훅(bin/confirm-hook.py)이 실제로 확인 창을 띄웠을 때만 기록한다 — 훅이 없으면 확인 창 없이 실행됐으므로 승인하지 않는다
  const marker = `${reqHome}/.local/state/claude-approvals/asked/${target}`
  const asked = await $.fs.read(marker).catch(() => '')
  if (asked !== 'asked') {
    await update($, reqMsg, () => `⚠️ 확인 창 훅이 등록되지 않아 승인하지 않았습니다 — ! bash ~/.claude/skills/${MOD_NAME}/bin/install-hook.sh`)
    return
  }
  await $.fs.write(marker, '')
  const m = await decide($, reqHome, req, allowed, '확인 창', [], true)
  await update($, reqMsg, () => m)
  await pollRequests($)
}

export const register: Register = on => {
  let isActive = false
  let timers: Timer[] = []
  let polishDue = false

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const home = (await $.env.get('HOME')) ?? ''
    root = `${home}/Documents/johny-dev`
    waitersFile = `${home}/.local/state/blog-progress/approval-waiters.jsonl`
    isActive = e.cwd === root || e.cwd.startsWith(`${root}/`)
    for (const t of timers) t.cancel()
    timers = []
    if (!isActive) return result
    reqHome = (await $.env.get('HOME')) ?? ''
    {
      const home = reqHome
      scopeRoots = [`${home}/Documents/johny-dev`]
    }
    void pollRequests($)
    timers.push($.clock.every(REQ_POLL_MS, () => void pollRequests($)))
    await update($, waiting, () => '')
    await $.command.register({ name: 'blog', description: 'johny-dev 커밋 준비 상태 표를 대화창에 출력한다: --pin 고정, --off 해제, --help', argumentHint: '[--pin|--off|--help]' })
    void refresh($, true)
    timers.push(
      $.clock.every(FAST_MS, () => {
        const withPolish = polishDue
        polishDue = false
        void refresh($, withPolish)
      }),
    )
    timers.push($.clock.every(POLISH_MS, () => void refresh($, true)))
    timers.push(
      $.clock.every(FRAME_MS, () => {
        void read($, waiting).then(w => (w ? update($, tick, n => (n + 1) % 1000) : undefined))
      }),
    )
    return result
  })

  on('command.run', { command: 'blog' }, async ($, e) => {
    const a = e.args.trim().toLowerCase()
    if (a === '--help' || a === '-h') return { text: `**/blog 사용법**\n\n${BLOG_USAGE}` }
    if (a === '--off') {
      await update($, pinned, () => false)
      return { text: '입력창 위 고정을 해제했습니다.' }
    }
    if (a !== '' && a !== '--pin') return { text: `알 수 없는 입력입니다. 사용법:\n\n${BLOG_USAGE}` }
    await refresh($, true)
    if (a === '--pin') {
      await update($, pinned, () => true)
      return { text: `입력창 위에 고정했습니다. 해제는 /blog --off\n\n${await summary($)}` }
    }
    return { text: await summary($) }
  })

  on('tool.call', async ($, e, next) => {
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
    const confirmTarget = e.tool === 'Bash' ? e.command.match(CONFIRM_RE)?.[1] : undefined
    if (confirmTarget) {
      const out = await next(e)
      await update($, waiting, () => '')
      await onConfirm($, confirmTarget, out.deny === undefined && !out.isError)
      return out
    }
    let ran: Awaited<ReturnType<typeof next>>
    try {
      ran = await next(e)
    } finally {
      if ((await read($, waiting)).startsWith(APPROVAL)) await update($, waiting, () => '')
    }
    const path = e.tool === 'Edit' || e.tool === 'Write' ? e.file_path : ''
    const command = e.tool === 'Bash' ? e.command : ''
    if (/\/(blog|static\/diagrams)\//.test(path) || /scan-polishing\.py --allow/.test(command)) polishDue = true
    if (/feedback\.py|approve\.sh|git\s+(commit|push|add|checkout|restore|stash)|gh\s+auth\s+switch/.test(command)) void refresh($, polishDue)
    return ran
  })


  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!isActive || e.props.hasSurvey) return next(e)
    const reqs = await read($, requests)
    const rmsg = await read($, reqMsg)
    const r = await read($, ready)
    const wait = await read($, waiting)
    const pin = await read($, pinned)
    const frame = await read($, tick)
    const msg = await read($, approveMsg)
    const asking = Boolean(r) && needsApproval(r as Readiness) && (await read($, approveDismissed)) !== approvalKey(r as Readiness)
    const show = Boolean(r) && (pin || asking || (r?.changed.length ?? 0) > 0 || (r?.pending ?? 0) > 0)
    if (!show && !wait && reqs.length === 0 && !rmsg) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const outer = Math.max(40, e.props.bodyColumns)
    return (
      <Box flexDirection="column" gap={1} marginTop={1}>
        <RequestCards ui={ui} reqs={reqs} avail={Math.max(40, e.props.bodyColumns)} msg={rmsg} onDecide={(r, ok) => void onDecide($, r, ok, 'johny-dev')} />
        {wait && (
          <Text color="warning" bold wrap="truncate-end">
            {`${SPINNER[frame % SPINNER.length] ?? ''} ⏸️ ${wait} · Claude 가 답을 기다립니다`}
          </Text>
        )}
        {show && r && asking && !pin && (
          <ApprovalCard
            ui={ui}
            r={r}
            avail={outer}
            msg={msg}
            onApprove={() => void approve($)}
            onLater={() => void update($, approveDismissed, () => approvalKey(r))}
          />
        )}
        {show && r && pin && (
          <BlogView
            ui={ui}
            r={r}
            avail={outer}
            msg={msg}
            onApprove={() => void approve($)}
            onRefresh={() => void refresh($, true)}
            onClose={() => void update($, pinned, () => false)}
          />
        )}
        {show && r && !pin && (
          <Box flexDirection="column" gap={1} borderStyle="round" borderColor={isReady(r) ? 'success' : 'claude'} paddingX={1} width={outer}>
            <Text bold>{isReady(r) ? '🚦 커밋 준비  ·  ✅ 커밋 가능' : '🚦 커밋 준비'}</Text>
            <Table ui={ui} avail={outer - 4} cols={READY_COLS} rows={[readinessRow(r)]} />
          </Box>
        )}
      </Box>
    )
  })

  // /blog 결과 자리에 테두리 표로 그린다(상태가 바뀌면 다시 그림)
  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    // 명령 결과 글 앞에 Claude Code 가 붙이는 플러그인 이름("blog-progress: ")은 떼고 본다
    if (e.props.command !== 'blog' || e.props.isErrored || !e.props.text.replace(/^[\w-]+:\s*/, '').startsWith(PRINT_HEAD)) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    return (
      <Box marginY={1}>
        <BlogView
          ui={ui}
          r={await read($, ready)}
          avail={Math.max(40, (e.viewport?.columns ?? 120) - 2)}
          msg={await read($, approveMsg)}
          onApprove={() => void approve($)}
          onRefresh={() => void refresh($, true)}
        />
      </Box>
    )
  })
}
