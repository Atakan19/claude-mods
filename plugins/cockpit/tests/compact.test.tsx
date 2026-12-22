import { expect, mock, test } from 'claude-code/testing'

const usage = (tokens: number | undefined, total: number) => ({ startedAt: 0, context: { ...(tokens === undefined ? {} : { tokens }), window: 200_000, breakdown: { totalTokens: total, categories: [] } }, rateLimits: [] })

test('after /compact the band shows the new size, before the next reply', { options: { language: 'en', pane: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  let now = usage(150_000, 150_000)
  on('session.usage', () => ({ value: now }) as never)
  on('session.compact', (_, e) => {
    // The swap comes after the hooks; `precompute` swaps nothing.
    return { messages: e.messages, tokensBefore: 150_000, ...(e.trigger === 'precompute' ? {} : { tokensAfter: 4_000 }) }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('settings.read', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.repo', () => ({ value: null }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const band = () =>
    $.ui.mount({
      plugin: 'cockpit',
      component: 'AbovePrompt',
      surface: 'desktop',
      props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
    })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  let shown = await band()
  expect(await shown.find({ type: 'Text', text: '150k' })).toBeTruthy()
  await shown.unmount()

  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'hi', toolUses: [] }] } as never)
  now = usage(undefined, 24_000)
  await clock.advance(400)
  shown = await band()
  expect(await shown.find({ type: 'Text', text: '24k' })).toBeTruthy()
  expect(await shown.find({ type: 'Text', text: '150k' })).toBeFalsy()
  await shown.unmount()
})
