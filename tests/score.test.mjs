import test from 'node:test'
import assert from 'node:assert/strict'
import { turns, summarize, analyze, evidence, replay, source } from '../src/lab.ts'

const miss = turns.find((p) => p.scene === 'aquarium' && p.turn === 2)
const data = evidence(miss, 500)
const signal = new AbortController().signal

test('reproduces the published sample, including wrong answers in timing', () => {
  const s = summarize(turns, 500)
  assert.equal(new Set(turns.map((p) => p.question)).size, 20)
  assert.deepEqual(
    [s.attempts, s.fast, s.useful, Math.round(s.median), Math.round(s.p95)],
    [40, 40, 38, 328, 347],
  )
  assert.equal(miss.recognized, miss.question)
  assert.equal(miss.expected, '9 am')
  assert.deepEqual(miss.ms, { livekit: 323.667, pipecat: 332.333 })
})

test('scoring is per reply with a strict upper bound and no negative gaps', () => {
  const s = summarize(turns, 330)
  assert.deepEqual([s.fast, s.useful], [25, 24])
  const fixture = { ...turns[0], ms: { livekit: -1, pipecat: 500 } }
  assert.equal(summarize([fixture], 500).fast, 0)
})

test('tool only reads the selected pair, takes no input and honors cancellation', async () => {
  const tools = source(data)
  const [tool] = await tools.listTools()
  assert.equal(tool.annotations.readOnlyHint, true)
  assert.deepEqual(JSON.parse(await tools.callTool(tool.name, {})), data)
  await assert.rejects(tools.callTool(tool.name, { turn: 3 }))
  await assert.rejects(tools.callTool('other', {}))
  await assert.rejects(tools.callTool(tool.name, {}, { signal: AbortSignal.abort() }))
})

test('the real SDK runs one tool per replay for all twenty pairs', async () => {
  for (const p of turns) {
    let reads = 0
    let stream = ''
    const answer = await analyze(
      replay,
      evidence(p, 500),
      'check',
      signal,
      (t) => (stream += t),
      () => reads++,
    )
    assert.equal(reads, 1)
    assert.equal(answer, stream)
    assert.ok(answer.includes(p.expected))
    assert.equal(answer.includes('last admission time'), p === miss)
  }
})

test('a model skipping the tool cannot present an unsupported answer', async () => {
  const session = {
    async chat({ onText }) {
      onText('unsupported')
      return {
        message: { role: 'assistant', content: 'unsupported' },
        finishReason: 'stop',
        model: 'fixture',
      }
    },
  }
  const visible = []
  await assert.rejects(
    analyze(
      session,
      data,
      'check',
      signal,
      (t) => visible.push(t),
      () => {},
    ),
    /No evidence/,
  )
  assert.deepEqual(visible, [])
})
