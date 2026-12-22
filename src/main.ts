import {
  AiConnect,
  failureCodeOf,
  type ConnectionState,
  type ProviderSession,
} from '@tensorpass/aiconnect'
import { analyze, evidence, replay, summarize, turns } from './lab.ts'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const deadline = get<HTMLSelectElement>('deadline')
const plot = get('plot')
const trace = get('trace')
const output = get('output')
const run = get('run')
const stop = get('stop')
const toggle = get('toggle')
const wallet = get('wallet')
const status = get('status')
const connect = get('connect')
const install = get<HTMLAnchorElement>('install')
const form = document.querySelector('form')!
const send = form.querySelector('button')!
let client: AiConnect | undefined
let active: AbortController | undefined
let selected = turns.findIndex((t) => t.result === 'Content miss')
const current = () => evidence(turns[selected], Number(deadline.value))

function finish() {
  active = undefined
  stop.hidden = true
  send.disabled = false
  run.hidden = !wallet.hidden
}

function clear() {
  active?.abort()
  finish()
  trace.textContent = ''
  output.textContent = ''
}

function show(index: number) {
  clear()
  selected = (index + turns.length) % turns.length
  const p = turns[selected]
  const { benchmark: b } = current()
  get('useful').textContent = `${b.useful}/${b.attempts}`
  get('fast').textContent = `${b.fast}/${b.attempts}`
  get('median').textContent = `${Math.round(b.median)} ms`
  get('p95').textContent = `${Math.round(b.p95)} ms`
  get('pair').textContent = `${p.scene === 'gallery' ? 'Gallery' : 'Aquarium'} · Q${p.turn}`
  get('question').textContent = `“${p.question}”`
  get('heard').textContent = p.recognized === p.question ? 'Exact match' : p.recognized
  get('said').textContent = p.generated
  get('expected').textContent = p.expected
  get('times').replaceChildren()
  for (const [name, ms] of [
    ['LiveKit', p.ms.livekit],
    ['Pipecat', p.ms.pipecat],
  ] as const) {
    const row = document.createElement('div')
    const fast = ms < b.deadline
    const correct = p.result === 'In time'
    row.textContent = `${name} · ${ms.toFixed(1)} ms`
    const outcome = document.createElement('span')
    outcome.textContent = !correct ? (fast ? 'Wrong answer' : 'Wrong & late') : fast ? 'On time' : 'Late'
    outcome.className = correct && fast ? 'pass' : 'miss'
    row.append(outcome)
    get('times').append(row)
  }
  get('data').textContent = JSON.stringify(current(), null, 2)
  Array.from(plot.children).forEach((el, i) => el.setAttribute('aria-pressed', String(i === selected)))
  plot.style.setProperty('--limit', `${b.deadline - 300}%`)
  plot.classList.toggle('limited', b.deadline < 400)
}

turns.forEach((p, i) => {
  const button = document.createElement('button')
  const wrong = p.result === 'Content miss'
  button.title = `${p.scene} Q${p.turn} · LiveKit ${p.ms.livekit} ms, Pipecat ${p.ms.pipecat} ms · ${wrong ? 'Wrong answer' : 'Correct'}`
  button.setAttribute('aria-label', button.title)
  if (wrong) button.className = 'wrong'
  for (const ms of Object.values(p.ms)) {
    const bar = document.createElement('i')
    bar.style.height = `${ms - 300}%`
    button.append(bar)
  }
  button.onclick = () => show(i)
  plot.append(button)
})
deadline.onchange = () => show(selected)
get('prev').onclick = () => show(selected - 1)
get('next').onclick = () => show(selected + 1)
show(selected)

function render(state: ConnectionState) {
  if (wallet.hidden) return
  if (state.status !== 'connected' && active) clear()
  install.hidden = state.status !== 'noWallet'
  connect.hidden = !['error', 'disconnected'].includes(state.status)
  form.hidden = state.status !== 'connected'
  switch (state.status) {
    case 'connected':
      status.textContent = `Connected to ${state.providerName}.`
      break
    case 'checking':
      status.textContent = 'Looking for AI Wallet…'
      break
    case 'noWallet':
      status.textContent = 'Install AI Wallet, add an AI account, then reload this page.'
      break
    case 'disconnected':
      status.textContent = 'Choose an account in AI Wallet, then approve this site.'
      break
    case 'connecting':
      status.textContent = 'Approve this site in AI Wallet.'
      break
    case 'signingIn':
      status.textContent = 'Finish signing in to your account.'
      break
    case 'error':
      status.textContent =
        state.reason === 'declined' || state.code === 'site_declined'
          ? 'Approval declined. Reconnect or try the local replay.'
          : state.code === 'no_account' || state.code === 'wallet_not_set_up'
            ? 'Add an AI account in AI Wallet, then connect again.'
            : state.message
  }
}

toggle.onclick = () => {
  wallet.hidden = !wallet.hidden
  clear()
  toggle.textContent = wallet.hidden ? 'Use my AI' : 'Back to replay'
  get('mode').textContent = wallet.hidden ? 'Local' : 'Wallet'
  get('help').textContent = wallet.hidden
    ? 'Replay the SDK tool call locally with a scripted response. No account needed.'
    : 'Asking shares your question and public tool data with your AI provider. Your plan’s usage limits apply.'
  if (wallet.hidden) return
  if (!client) {
    client = new AiConnect({ freeAnswers: false })
    client.subscribe(render)
    install.href = client.installUrl
  }
  render(client.state)
}
connect.onclick = () =>
  client?.connect().catch(() => {
    status.textContent = 'Connection failed. Reopen AI Wallet and retry.'
  })

async function ask(session: ProviderSession, question: string) {
  if (active || !question) return
  const request = new AbortController()
  active = request
  stop.hidden = false
  send.disabled = true
  run.hidden = true
  output.textContent = ''
  trace.textContent = 'Requesting evidence…'
  try {
    const result = await analyze(
      session,
      current(),
      question,
      request.signal,
      (text) => {
        if (active === request) output.textContent += text
      },
      () => {
        if (active === request) trace.textContent = 'read_voice_turn · 2 measurements'
      },
    )
    if (active === request) output.textContent = result
  } catch (error) {
    if (active !== request) return
    output.textContent = ''
    trace.textContent =
      failureCodeOf(error) === 'no_account'
        ? 'Add an account in AI Wallet, then retry.'
        : error instanceof Error && error.message.startsWith('No evidence')
          ? error.message
          : 'Answer unavailable. Retry or switch to local replay.'
  } finally {
    if (active === request) finish()
  }
}
stop.onclick = () => {
  clear()
  trace.textContent = 'Stopped.'
}
run.onclick = () => ask(replay, 'Check the selected replies against the deadline and expected answer.')
form.onsubmit = (event) => {
  event.preventDefault()
  const question = get<HTMLTextAreaElement>('ask').value.trim()
  if (client?.state.status === 'connected') void ask(client.state.session, question)
}
