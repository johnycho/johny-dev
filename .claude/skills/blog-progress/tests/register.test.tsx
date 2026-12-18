import { expect, test } from 'claude-code/testing'

import { activeAccount, needsApproval, parseApprovalTable, parseChanged, parsePending, parsePolish, pendingCount, readySignalOf } from '../hooks/register'
import { layoutColumns } from '../hooks/table'

test('피드백 원장 출력을 읽는다', async () => {
  expect(pendingCount('기록 160건(자동 처리 18, 처리 140, 미처리 2)')).toBe(2)
  const items = parsePending('=== F0159 (2026-12-17T13:02:15)\nstatus\n\n=== F0160 (2026-12-17T13:30:13)\n여러 줄\n내용\n\n미처리 2건. 각각 ...')
  expect(items.map(i => i.id)).toEqual(['F0159', 'F0160'])
  expect(items[0]?.ts).toBe('12-17 13:02')
  expect(items[1]?.text).toBe('여러 줄 내용')
})

test('폴리싱 스캔 출력을 읽는다', async () => {
  const p = parsePolish('  blog/2026-01-01-a.mdx — 3건\n  static/diagrams/x.html — 1건\n총 4건(예외 등록으로 제외 121건).')
  expect(p.total).toBe(4)
  expect(p.byFile).toEqual([
    { path: 'blog/2026-01-01-a.mdx', count: 3 },
    { path: 'static/diagrams/x.html', count: 1 },
  ])
  expect(parsePolish('총 0건(예외 등록으로 제외 121건).').total).toBe(0)
})

test('git 상태와 gh 계정을 읽는다', async () => {
  expect(parseChanged(' M blog/a.mdx\n?? blog/b.mdx\n')).toEqual([
    { path: 'blog/a.mdx', status: '수정' },
    { path: 'blog/b.mdx', status: '새 파일' },
  ])
  const gh = '  ✓ Logged in to github.com account johny-cho (keyring)\n  - Active account: true\n  ✓ Logged in to github.com account johnycho (keyring)\n  - Active account: false'
  expect(activeAccount(gh)).toBe('johny-cho')
})

test('표 폭 계산', async () => {
  const r = layoutColumns([{ title: 'a', width: 10 }, { title: 'b', width: 10, drop: 1 }, { title: 'c', width: 10 }], 25)
  expect(r.shown).toEqual([0, 2])
})

test('승인 대기 판정과 대응표', async () => {
  const rows = parseApprovalTable('| id | 메시지 | 처리 | 근거 |\n|---|---|---|---|\n| F0159 | status | 피드백아님 | 상태 확인 |\n')
  expect(rows).toEqual([{ id: 'F0159', message: 'status', kind: '피드백아님', note: '상태 확인' }])
  const base = { pending: 0, ruleSyncOk: false, ruleSyncReasons: ['미승인 처리 결과 F0159 (피드백아님)'] }
  expect(needsApproval(base)).toBe(true)
  expect(needsApproval({ ...base, pending: 1 })).toBe(false)
  expect(needsApproval({ ...base, ruleSyncReasons: ['회귀 테스트 실패: x'] })).toBe(false)
  expect(needsApproval({ ...base, ruleSyncOk: true, ruleSyncReasons: [] })).toBe(false)
})

const BAND = {
  plugin: 'blog-progress',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 120, scroll: { offset: 0, bodyRows: 30 } },
} as const

test('승인 카드는 입력창 위에 고정하지 않는다(승인 대상은 approve.sh 확인 창 사유 글에 보인다)', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'commit-status' } }))
  on('env.get', () => ({ value: '/home/u' }))
  on('clock.now', () => ({ value: 1_000_000 }))
  on('clock.every', () => ({ value: { cancel: () => undefined } }))
  on('process.run', (_, e) => {
    const argv = (e as { argv: string[] }).argv.join(' ')
    const out = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '' } })
    if (argv.includes('feedback.py status')) return out('기록 1건(자동 처리 0, 처리 1, 미처리 0)')
    if (argv.includes('feedback.py pending')) return out('미처리 메시지 없음')
    if (argv.includes('feedback.py check')) return out('  - 미승인 처리 결과 F0161 (피드백아님)\n  - 승인 뒤 파일이 바뀜: 다시 승인', 1)
    if (argv.includes('feedback.py table')) return out('| id | 메시지 | 처리 | 근거 |\n|---|---|---|---|\n| F0161 | 대기 | 피드백아님 | mod 프롬프트 |')
    if (argv.startsWith('gh ')) return out('  ✓ Logged in to github.com account johnycho (keyring)\n  - Active account: true')
    if (argv.startsWith('git ')) return out('')
    return out('총 0건')
  })
  await $.session.start({ cwd: '/home/u/Documents/johny-dev', surface: 'terminal', isInteractive: true })
  await new Promise(r => setTimeout(r, 50))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /승인 필요/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /커밋 준비/ })).toBeDefined()
  await ui.unmount()
})

test('/commit-status: [✕] 로 저절로 보이는 표를 숨기고, 명령으로 다시 보이며, --pin 은 늘 보이고 [✕] 로 해제', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'commit-status' } }))
  on('env.get', () => ({ value: '/home/u' }))
  on('clock.now', () => ({ value: 1_000_000 }))
  on('clock.every', () => ({ value: { cancel: () => undefined } }))
  on('process.run', (_, e) => {
    const argv = (e as { argv: string[] }).argv.join(' ')
    const out = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '' } })
    if (argv.includes('feedback.py status')) return out('기록 1건(자동 처리 0, 처리 1, 미처리 0)')
    if (argv.includes('feedback.py pending')) return out('미처리 메시지 없음')
    if (argv.includes('feedback.py check')) return out('rule-sync 통과')
    if (argv.includes('feedback.py table')) return out('승인 대기 중인 처리 결과 없음')
    if (argv.startsWith('gh ')) return out('  ✓ Logged in to github.com account johnycho (keyring)\n  - Active account: true')
    if (argv.startsWith('git ')) return out(' M blog/a.mdx\n')
    return out('총 0건')
  })
  await $.session.start({ cwd: '/home/u/Documents/johny-dev', surface: 'terminal', isInteractive: true })
  await new Promise(r => setTimeout(r, 50))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /커밋 준비/ })).toBeDefined()
  // 제목에 가운데점이 없다
  expect(await ui.find({ type: 'Text', text: /·/ })).toBeUndefined()
  await ui.press({ key: 'close' })
  await ui.unmount()
  const hidden = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await hidden.find({ type: 'Text', text: /커밋 준비/ })).toBeUndefined()
  await hidden.unmount()
  await $.command.run({ command: 'commit-status', args: '--pin' })
  const pinned = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await pinned.find({ type: 'Text', text: /커밋 준비/ })).toBeDefined()
  await pinned.press({ key: 'close' })
  await pinned.unmount()
  // 고정을 풀면 다시 저절로 보이는 표로 돌아온다(명령 실행으로 숨김도 풀렸다)
  const after = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await after.find({ type: 'Text', text: /커밋 준비/ })).toBeDefined()
  await after.unmount()
})

test('커밋 준비 신호등: 커밋 가능 🟢, 남은 일 🟡, 미처리 피드백 🔴', async () => {
  const base = { pending: 0, pendingItems: [], ruleSyncOk: true, ruleSyncReasons: [], polishTotal: 0, polishByFile: [], ghAccount: 'johnycho', changed: [], readAt: 0, polishAt: 0, toApprove: [] }
  expect(readySignalOf(null)).toBe('')
  expect(readySignalOf(base)).toBe('🟢 커밋 가능')
  expect(readySignalOf({ ...base, ruleSyncOk: false })).toBe('🟡 할 일 남음')
  expect(readySignalOf({ ...base, polishTotal: 2 })).toBe('🟡 할 일 남음')
  expect(readySignalOf({ ...base, ghAccount: 'johny-cho' })).toBe('🟡 할 일 남음')
  expect(readySignalOf({ ...base, pending: 1, ruleSyncOk: false })).toBe('🔴 커밋 막힘')
})
