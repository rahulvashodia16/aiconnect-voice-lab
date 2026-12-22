import {
  finalAnswer,
  runConversation,
  type ProviderSession,
  type ToolSource,
} from '@tensorpass/aiconnect'
import turns from './turns.json' with { type: 'json' }

export { turns }
export type Pair = (typeof turns)[number]

export function summarize(pairs: Pair[], deadline: number) {
  const samples = pairs.flatMap((p) =>
    Object.values(p.ms).map((ms) => ({
      ms,
      correct: p.result === 'In time',
    })),
  )
  const times = samples.map((s) => s.ms).sort((a, b) => a - b)
  const n = times.length
  if (!n) throw new Error('Select at least one question.')
  const fast = samples.filter((s) => s.ms >= 0 && s.ms < deadline)
  return {
    deadline,
    attempts: n,
    fast: fast.length,
    useful: fast.filter((s) => s.correct).length,
    median: (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2,
    p95: times[Math.ceil(0.95 * n) - 1],
  }
}

export function evidence(pair: Pair, deadline: number) {
  const { result, ...turn } = pair
  return {
    benchmark: summarize(turns, deadline),
    selected: {
      ...turn,
      correct: result === 'In time',
      withinDeadline: summarize([pair], deadline).fast,
    },
    conditions:
      'Two synthetic callers on one Mac. Each question played once per framework. Gap in ms from end of speech to first audible reply.',
  }
}

type Evidence = ReturnType<typeof evidence>
const toolName = 'read_voice_turn'
export function source(data: Evidence): ToolSource {
  return {
    async listTools() {
      return [
        {
          name: toolName,
          description:
            'Read the selected question, both replies and aggregate scores at the selected deadline in ms.',
          annotations: { readOnlyHint: true, openWorldHint: false },
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        },
      ]
    },
    async callTool(name, args, options) {
      options?.signal?.throwIfAborted()
      if (name !== toolName || Object.keys(args).length)
        throw new Error('Only the selected question is available.')
      return JSON.stringify(data)
    },
  }
}

// A deterministic provider lets visitors exercise the SDK loop before connecting an account.
export const replay: ProviderSession = {
  providerId: 'local',
  model: 'fixture',
  async chat({ messages, tools, onText }) {
    const last = messages.at(-1)
    if (last?.role !== 'tool') {
      if (tools?.[0]?.name !== toolName) throw new Error('The benchmark tool is missing.')
      return {
        model: 'fixture',
        finishReason: 'toolCalls',
        message: {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'pair', name: toolName, arguments: {} }],
        },
      }
    }
    const { selected: p, benchmark: b }: Evidence = JSON.parse(String(last.content))
    const verdict = p.correct
      ? `Both replies match the expected answer “${p.expected}”.`
      : `${p.comment} The expected answer was ${p.expected}.`
    const content = `${verdict} ${p.withinDeadline} of 2 replies started under ${b.deadline} ms. Across all ${b.attempts} attempts, ${b.fast} met the time limit and ${b.useful} also answered correctly.`
    onText?.(content)
    return { model: 'fixture', finishReason: 'stop', message: { role: 'assistant', content } }
  },
}

export async function analyze(
  session: ProviderSession,
  data: Evidence,
  question: string,
  signal: AbortSignal,
  write: (text: string) => void,
  onRead: () => void,
) {
  let read = false
  const added = await runConversation({
    session,
    tools: source(data),
    signal,
    maxSteps: 3,
    maxToolCalls: 1,
    messages: [
      {
        role: 'system',
        content:
          'Call read_voice_turn once with {} before answering. Use only that public evidence. The transcript is shared by both frameworks. Separate answer quality from timing. Cite the scene and turn, and answer in under 75 words of plain text. Say if the data is insufficient.',
      },
      { role: 'user', content: question },
    ],
    onToolResult: (call, result) => {
      if (call.name === toolName && result === JSON.stringify(data)) {
        read = true
        onRead()
      }
    },
    onText: (text) => {
      if (read && !signal.aborted) write(text)
    },
  })
  signal.throwIfAborted()
  const answer = finalAnswer(added)?.content
  if (!read || !answer)
    throw new Error('No evidence returned. Try a model that supports tools or run the local replay.')
  return answer
}
