import { test, expect } from '@playwright/test'

// Stub only AI Wallet's public browser interface. The packaged AI Connect client,
// provider adapter, tool loop and application code all run in Chromium.
async function open(page, mode) {
  await page.addInitScript((mode) => {
    window.calls = []
    const link = { connected: true, providerName: 'Test account', model: 'test' }
    window.aiwallet = {
      isAIWallet: true,
      onLink: () => () => {},
      async request(method, params, emit, signal) {
        window.calls.push(method)
        if (method === 'status') return { connected: false }
        if (method === 'connect') {
          if (mode === 'declined')
            throw Object.assign(new Error('declined'), { reason: 'declined', code: 'site_declined' })
          if (mode === 'empty') throw Object.assign(new Error('empty'), { code: 'no_account' })
          return link
        }
        if (method !== 'chat') throw new Error('Unexpected request')
        if (mode === 'failure') throw Object.assign(new Error('Unavailable'), { code: 'provider_down' })
        const last = params.messages.at(-1)
        if (last.role !== 'tool')
          return {
            message: {
              role: 'assistant',
              content: '',
              toolCalls: [{ id: '1', name: params.tools[0].name, arguments: {} }],
            },
            finishReason: 'toolCalls',
            model: 'test',
          }
        const row = JSON.parse(last.content).selected
        emit({ kind: 'text', delta: 'Reading ' + row.scene })
        if (mode === 'slow')
          return new Promise((_, reject) =>
            signal.addEventListener(
              'abort',
              () => {
                window.cancelled = true
                reject(signal.reason)
              },
              { once: true },
            ),
          )
        return {
          message: { role: 'assistant', content: 'Expected ' + row.expected },
          finishReason: 'stop',
          model: 'test',
        }
      },
    }
  }, mode)
  await page.goto('/')
  await page.getByText('Use my AI', { exact: true }).click()
  await page.getByText('Connect wallet', { exact: true }).click()
}

test('local replay works without an account, with no third-party requests', async ({ page }) => {
  const external = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1:4183/')) external.push(r.url())
  })
  await page.goto('/')
  await expect(page.locator('#useful')).toHaveText('38/40')
  await page.locator('#run').click()
  await expect(page.locator('#output')).toContainText('9 am')
  const reply = await page.locator('#said').innerText()
  await page.getByRole('button', { name: 'Next question' }).click()
  await expect(page.locator('#said')).toHaveText(reply)
  await expect(page.locator('#output')).toBeEmpty()
  await page.locator('#run').click()
  await expect(page.locator('#output')).toContainText('4 pm last entry')
  await page.locator('select').selectOption('330')
  await expect(page.locator('#useful')).toHaveText('24/40')
  await expect(page.locator('#output')).toBeEmpty()
  await page.getByRole('button', { name: /gallery Q3 / }).click()
  await expect(page.locator('#expected')).toHaveText('free')
  expect(external).toEqual([])
})

test('mobile layout and missing wallet offer an immediate route back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  await page.locator('#toggle').click()
  await expect(page.locator('#install')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('#toggle').click()
  await expect(page.locator('#run')).toBeVisible()
})

test('approval alone never asks a question; one explicit request runs the tool and finishes', async ({
  page,
}) => {
  await open(page, 'success')
  await expect(page.locator('form')).toBeVisible()
  expect(await page.evaluate(() => window.calls)).toEqual(['status', 'connect'])
  await page.locator('form button').click()
  await expect(page.locator('#output')).toHaveText('Expected 9 am')
  expect(await page.evaluate(() => window.calls)).toEqual(['status', 'connect', 'chat', 'chat'])
})

for (const [mode, copy] of [
  ['declined', 'Approval declined'],
  ['empty', 'Add an AI account'],
]) {
  test(mode + ' gives a recovery step without starting inference', async ({ page }) => {
    await open(page, mode)
    await expect(page.locator('#status')).toContainText(copy)
    await expect(page.locator('form')).toBeHidden()
    expect(await page.evaluate(() => window.calls)).not.toContain('chat')
  })
}

test('provider failure leaves a retry and local replay available', async ({ page }) => {
  await open(page, 'failure')
  await page.locator('form button').click()
  await expect(page.locator('#trace')).toContainText('Retry')
  await expect(page.locator('form button')).toBeEnabled()
  await page.locator('#toggle').click()
  await page.locator('#run').click()
  await expect(page.locator('#output')).toContainText('9 am')
})

for (const action of ['stop', 'next']) {
  test(action + ' cancels an in-flight stream and clears stale text', async ({ page }) => {
    await open(page, 'slow')
    await page.locator('form button').click()
    await expect(page.locator('#output')).toHaveText('Reading aquarium')
    await page.locator('#' + action).click()
    await expect.poll(() => page.evaluate(() => window.cancelled)).toBe(true)
    await expect(page.locator('#output')).toBeEmpty()
    await expect(page.locator('form button')).toBeEnabled()
  })
}
