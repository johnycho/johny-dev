import { expect, mock, test } from 'claude-code/testing'

// /board 를 명령으로 점검한다: 선택지 창(인자 없음·--pin·취소), 고정·해제, 버튼, 출력 카드, 다른 레포 세션
const PLUGIN = 'blog-progress'
const PERIOD = 30_000
const CWD = '/home/u/Documents/johny-dev'
const ARG = 'ready'
const NAME = '커밋 준비'
const CHOICE = '커밋 준비 (피드백·폴리싱·승인·계정)'
const PIN_TITLE = /johny-dev 커밋 준비/

type On = Parameters<Parameters<typeof test>[1]>[1]

const mocks = (on: On) => {
  const counter = { runs: 0 }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  on('command.register', () => ({ value: { command: 'board' } }))
  on('ui.notify', () => ({ value: undefined }))
  const clock = mock.clock(on, { now: 1_000_000 })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('process.run', (_, e) => {
    counter.runs++
    const argv = (e as { argv: string[] }).argv.join(' ')
    const out = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '' } })
    if (argv.includes('feedback.py status')) return out('기록 1건(자동 처리 0, 처리 1, 미처리 0)')
    if (argv.includes('feedback.py pending')) return out('미처리 메시지 없음')
    if (argv.includes('feedback.py check')) return out('')
    if (argv.includes('feedback.py table')) return out('')
    if (argv.startsWith('gh ')) return out('  ✓ Logged in to github.com account johnycho (keyring)\n  - Active account: true')
    if (argv.startsWith('git ')) return out('')
    return out('총 0건')
  })
  return Object.assign(counter, { clock })
}

const ask = (on: On, answer: string | null) =>
  on('tool.call', (_, e) => {
    if (e.tool !== 'AskUserQuestion') return { result: {} }
    if (answer === null) return { deny: '사용자가 취소함' }
    return { result: { questions: e.questions, answers: { [e.questions[0]?.question ?? '']: answer } } }
  })

const band = (cols: number) => ({ plugin: PLUGIN, component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: cols, scroll: { offset: 0, bodyRows: 40 } } }) as const
const text = (r: unknown) => JSON.stringify(r)

test('/board 인자 없음 → 선택지 → 출력(고정 안 됨)', async ($, on) => {
  mocks(on)
  ask(on, CHOICE)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: 'board', args: '' })
  expect(text(r)).toContain(`📋 화면 출력: ${NAME}`)
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'close' })).toBeUndefined()
  await ui.unmount()
})

test('/board --pin → 선택지 → 고정(한 줄 안내), 입력창 위 보드, 버튼', async ($, on) => {
  const counter = mocks(on)
  ask(on, CHOICE)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: 'board', args: '--pin' })
  expect(text(r)).toContain(`📌 ${NAME}을(를) 입력창 위에 고정했습니다 · 해제 /board --off`)
  expect(text(r)).not.toContain('|')
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: PIN_TITLE })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '↻ 새로고침' })
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  await ui.press({ key: 'close' })
  await ui.unmount()
  const after = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await after.find({ type: 'Button', key: 'close' })).toBeUndefined()
  await after.unmount()
})

test('/board 절 --pin 후 절 --off·--off, 선택지 취소', async ($, on) => {
  mocks(on)
  ask(on, null)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  expect(text(await $.command.run({ command: 'board', args: `${ARG} --pin` }))).toContain('📌')
  expect(text(await $.command.run({ command: 'board', args: `${ARG} --off` }))).toContain('고정을 해제했습니다')
  expect(text(await $.command.run({ command: 'board', args: '--off' }))).toContain('고정을 해제했습니다')
  expect(text(await $.command.run({ command: 'board', args: '' }))).toContain('선택을 취소했습니다')
  expect(text(await $.command.run({ command: 'board', args: 'xyz' }))).toContain('알 수 없는 입력입니다')
  expect(text(await $.command.run({ command: 'board', args: '-h' }))).toContain('/board 사용법')
})

test('출력 카드: 여러 mod 이름이 붙은 결과에서도 그리고 [↻] 가 새로 읽는다', async ($, on) => {
  const counter = mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'CommandOutput', surface: 'terminal', viewport: { columns: 160, rows: 40 }, props: { command: 'board', text: `a+b+${PLUGIN}: 📋 화면 출력: ${NAME}\n\n…`, isErrored: false } } as never)
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '↻ 새로고침' })
  expect(await ui.find({ type: 'Button', key: 'close' })).toBeUndefined()
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  await ui.unmount()
})

test('다른 레포 세션에서는 /board 를 다음 mod 에 넘긴다', async ($, on) => {
  mocks(on)
  on('command.run', () => ({ text: '다음 mod 의 답' }))
  await $.session.start({ cwd: '/home/u/elsewhere', surface: 'terminal', isInteractive: true })
  expect(text(await $.command.run({ command: 'board', args: ARG }))).toContain('다음 mod 의 답')
})

test('Claude 본문의 커밋 메시지 코드 블록을 본문 아래 카드로', async ($, on) => {
  mocks(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const msg = ['*repo-a* — 새 파일 `x.ts`', '```', 'feat: 무엇을 한다', '', '- 첫째', '', 'Co-Authored-By: Claude <c@x>', '```'].join('\n')
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, component: 'AssistantMessage', surface, props: { text: msg, isFirstOfReply: true } })
    expect(await ui.find({ type: 'Text', text: 'engine' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '✍️ 커밋 메시지 · repo-a' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  🆕 x.ts' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'feat: 무엇을 한다' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Co-Authored-By: Claude <c@x>' })).toBeDefined()
    await ui.unmount()
  }
})

test('원장 스크립트 실행 기록 아래 rule-sync 카드', async ($, on) => {
  mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const out = '=== F0159 (2026-12-17T13:02:15)\n여러 줄\n내용\n\n미처리 1건. 각각 …'
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: 't1', tool: 'Bash', input: { command: 'python3 .ai-agent-common/skills/rule-sync/feedback.py pending' }, isRunning: false, isErrored: false, isInterrupted: false, output: { stdout: out, stderr: '' } } })
  expect(await ui.find({ type: 'Text', text: '💬 미처리 피드백 · 1건' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'F0159 · 2026-12-17T13:02:15' })).toBeDefined()
  await ui.unmount()
})

test('ReportFindings 코드 리뷰 카드와, 리뷰 형식 하위 에이전트 결과도 펼친 카드', async ($, on) => {
  mocks(on)
  let id = ''
  on('tool.call', (_, e) => {
    id = e.tool_use_id
    const text = '## Critical\n- 없음\n## Recommended\n- a.ts:1 — 이름\n## Nit\n- 주석'
    return { result: { status: 'completed', agentId: 'a', content: [{ type: 'text', text }] }, text }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Agent', description: '리뷰', prompt: '리뷰', subagent_type: 'code-reviewer' })
  const row = (tid: string, tool: string, input: unknown) => ({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: tid, tool, input, isRunning: false, isErrored: false, isInterrupted: false } }) as const
  const a = await $.ui.mount(row(id, 'Agent', {}))
  expect(await a.find({ type: 'Text', text: '🤖 하위 에이전트 결과' })).toBeDefined()
  expect(await a.find({ type: 'Text', text: '주석' })).toBeDefined()
  await a.unmount()
  const f = await $.ui.mount(row('t-f', 'ReportFindings', { findings: [{ file: 'b.ts', line: 2, severity: 'nit', summary: '요약', failure_scenario: '시나리오' }] }))
  expect(await f.find({ type: 'Text', text: '🔎 코드 리뷰 · 1건' })).toBeDefined()
  expect(await f.find({ type: 'Text', text: '실패 시나리오  시나리오' })).toBeDefined()
  await f.unmount()
})

test('blog-review 리포트는 본문 아래 요약 카드', async ($, on) => {
  mocks(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const report = ['## 지양어', '- 12줄 · "핵심" · 요점으로 · 필수', '## MDX·렌더', '- 이상 없음', '## 프론트매터·구조', '- 30줄 · truncate 없음 · 추가 · 권장', '## 완료 체크리스트', '- [x] 단어', '- [ ] 빌드', '', '어떤 항목을 수정할까요?'].join('\n')
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'AssistantMessage', surface: 'terminal', props: { text: report, isFirstOfReply: true } })
  expect(await ui.find({ type: 'Text', text: '🔍 블로그 리뷰 결과' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '필수 1' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '권장 1' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '☑ 1/2' })).toBeDefined()
  await ui.unmount()
})

test('폴리싱 스캔 출력은 파일별 지적 카드', async ($, on) => {
  mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const out = ['\n### blog/2026-a.mdx — 1건 (육안 확인 필수)', '  [단어] 12: [핵심]  …핵심은 이것…', '\n총 1건(예외 등록으로 제외 0건). 좌열 표면형 932개 기준.'].join('\n')
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: 't-s', tool: 'Bash', input: { command: 'python3 .ai-agent-common/skills/blog-polishing/scan-polishing.py blog/2026-a.mdx' }, isRunning: false, isErrored: false, isInterrupted: false, output: { stdout: out, stderr: '' } } })
  expect(await ui.find({ type: 'Text', text: '✏️ 폴리싱 스캔 · 총 1건' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '[단어] 12: [핵심]  …핵심은 이것…' })).toBeDefined()
  await ui.unmount()
})

test('[↻ 새로고침] 을 누르면 다시 읽고 초까지 갱신 시각·안내를 보인다', async ($, on) => {
  const counter = mocks(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: unknown }).text ?? ''))
    return { value: undefined }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'board', args: `${ARG} --pin` })
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /\d\d:\d\d:\d\d 갱신$/ })).toBeUndefined()
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  expect(toasts.some(t => t === '↻ 새로고침했습니다' || t.startsWith('⚠️ 새로고침 실패'))).toBe(true)
  await ui.unmount()
  const after = await $.ui.mount({ ...band(160), surface: 'terminal' })
  if (toasts.includes('↻ 새로고침했습니다')) expect(await after.find({ type: 'Text', text: /\d\d:\d\d:\d\d 갱신$/ })).toBeDefined()
  expect((await after.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '↻ 새로고침' })
  await after.unmount()
})

test('고정 보드가 입력창 위 영역 한도의 절반 이하(노드·깊이·크기)', async ($, on) => {
  mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'board', args: `${ARG} --pin` })
  const ui = await $.ui.mount({ ...band(200), surface: 'terminal' })
  const tree = await ui.drawn()
  let nodes = 0
  let depth = 0
  const walk = (n: unknown, d: number) => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(c => walk(c, d))
    nodes++
    depth = Math.max(depth, d)
    for (const c of (n as { children?: unknown[] }).children ?? []) walk(c, d + 1)
  }
  walk(tree, 1)
  const chars = JSON.stringify(tree).length
  console.log(`MEASURE ${PLUGIN} nodes=${nodes} depth=${depth} chars=${chars}`)
  expect(depth).toBeLessThanOrEqual(16)
  expect(nodes).toBeLessThanOrEqual(10_000)
  expect(chars).toBeLessThanOrEqual(50_000)
  await ui.unmount()
})

test('session.start 가 이번 로드에서 돌지 않았어도 그리기·명령 때 주기 조회 타이머를 한 번만 건다', async ($, on) => {
  const counter = mocks(on)
  on('session.cwd', () => ({ value: '/home/u/Documents/johny-dev' }))
  for (let i = 0; i < 2; i++) {
    const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
    await ui.unmount()
  }
  await $.command.run({ command: 'board', args: `${ARG} --pin` })
  const before = counter.runs
  await counter.clock.advance(PERIOD)
  const one = counter.runs - before
  expect(one).toBeGreaterThan(0)
  await counter.clock.advance(PERIOD)
  // 타이머가 하나면 주기마다 같은 수만큼 늘어난다(둘이면 두 배)
  expect(counter.runs - before).toBe(one * 2)
})
