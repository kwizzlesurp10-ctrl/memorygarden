import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RemembranceCandlesPanel } from '@/components/garden/RemembranceCandlesPanel'

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('RemembranceCandlesPanel', () => {
  let mountNode: HTMLDivElement
  let root: Root | undefined

  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    mountNode?.remove()
    document.body.innerHTML = ''
    root = undefined
  })

  it('pre-fills today date so lighting a memorial candle works in one tap', () => {
    const onLight = vi.fn()
    mountNode = document.createElement('div')
    document.body.appendChild(mountNode)
    root = createRoot(mountNode)

    act(() => {
      root!.render(
        <RemembranceCandlesPanel
          candles={[]}
          onLight={onLight}
          onExtinguish={() => undefined}
        />,
      )
    })

    const dateInput = mountNode.querySelector('input[type="date"]') as HTMLInputElement
    expect(dateInput.value).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    const noteInput = mountNode.querySelector('input[type="text"]') as HTMLInputElement
    act(() => {
      setInputValue(noteInput, 'Grandma Rose')
    })

    const submit = mountNode.querySelector('[data-testid="light-memorial-candle-submit"]') as HTMLButtonElement
    act(() => {
      submit.click()
    })

    expect(onLight).toHaveBeenCalledTimes(1)
    expect(onLight.mock.calls[0]?.[0]).toMatchObject({
      date: dateInput.value,
      note: 'Grandma Rose',
    })
  })

  it('shows clear validation error instead of silent no-op if date is cleared', () => {
    const onLight = vi.fn()
    mountNode = document.createElement('div')
    document.body.appendChild(mountNode)
    root = createRoot(mountNode)

    act(() => {
      root!.render(
        <RemembranceCandlesPanel
          candles={[]}
          onLight={onLight}
          onExtinguish={() => undefined}
        />,
      )
    })

    const dateInput = mountNode.querySelector('input[type="date"]') as HTMLInputElement
    act(() => {
      setInputValue(dateInput, '')
    })

    const submit = mountNode.querySelector('[data-testid="light-memorial-candle-submit"]') as HTMLButtonElement
    act(() => {
      submit.click()
    })

    expect(onLight).not.toHaveBeenCalled()
    expect(mountNode.querySelector('[role="alert"]')?.textContent).toContain('remembrance date')
  })
})
