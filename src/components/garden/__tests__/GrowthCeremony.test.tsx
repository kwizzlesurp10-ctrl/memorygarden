import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { GrowthCeremony } from '@/components/garden/GrowthCeremony'

function mockMatchMedia(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) =>
      ({
        matches,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList,
  })
}

describe('GrowthCeremony planted-seed beacon', () => {
  let mountNode: HTMLDivElement
  let root: Root | undefined

  beforeEach(() => {
    mockMatchMedia(false)
  })

  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    mountNode?.remove()
    document.body.innerHTML = ''
    root = undefined
  })

  it('does not render the beacon when inactive', () => {
    mountNode = document.createElement('div')
    document.body.appendChild(mountNode)
    root = createRoot(mountNode)

    act(() => {
      root!.render(
        <svg>
          <GrowthCeremony active={false} glow="#ffd88a" rim="#ffb877">
            <circle cx={0} cy={0} r={4} />
          </GrowthCeremony>
        </svg>,
      )
    })

    expect(mountNode.querySelector('[data-testid="planted-seed-beacon"]')).toBeNull()
  })

  it('renders a centered beacon aimed at the newly planted seed when active', () => {
    mountNode = document.createElement('div')
    document.body.appendChild(mountNode)
    root = createRoot(mountNode)

    act(() => {
      root!.render(
        <svg>
          <GrowthCeremony active glow="#ffd88a" rim="#ffb877">
            <circle cx={0} cy={0} r={4} />
          </GrowthCeremony>
        </svg>,
      )
    })

    const beacon = mountNode.querySelector('[data-testid="planted-seed-beacon"]')
    expect(beacon).toBeTruthy()
    expect(beacon?.textContent).toContain('New seed')

    // Centered ground halo/ripples around (0, 2) rather than off-center (66, 80)
    const ellipses = [...(beacon?.querySelectorAll('ellipse') ?? [])]
    expect(ellipses.length).toBeGreaterThanOrEqual(2)
    for (const el of ellipses) {
      expect(el.getAttribute('cx')).toBe('0')
      expect(el.getAttribute('cy')).toBe('2')
    }
  })

  it('calls onComplete immediately when reduced motion is preferred while still showing the beacon', () => {
    mockMatchMedia(true)
    const onComplete = vi.fn()
    mountNode = document.createElement('div')
    document.body.appendChild(mountNode)
    root = createRoot(mountNode)

    act(() => {
      root!.render(
        <svg>
          <GrowthCeremony active glow="#ffd88a" rim="#ffb877" onComplete={onComplete}>
            <circle cx={0} cy={0} r={4} />
          </GrowthCeremony>
        </svg>,
      )
    })

    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(mountNode.querySelector('[data-testid="planted-seed-beacon"]')).toBeTruthy()
  })
})
