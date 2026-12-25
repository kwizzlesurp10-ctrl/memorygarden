import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { PlantStyleCustomizer } from '@/components/PlantStyleCustomizer'
import { GardenUnlocks } from '@/components/GardenUnlocks'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

describe('Pop-up menu and dialog viewport containment', () => {
  let mountNode: HTMLDivElement
  let root: Root | undefined

  beforeAll(() => {
    if (!window.matchMedia) {
      window.matchMedia = ((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })) as typeof window.matchMedia
    }
    if (!window.ResizeObserver) {
      window.ResizeObserver = class ResizeObserver {
        observe(): void {
          return undefined
        }
        unobserve(): void {
          return undefined
        }
        disconnect(): void {
          return undefined
        }
      }
    }
  })

  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    mountNode?.remove()
    document.body.innerHTML = ''
    root = undefined
  })

  function mount(element: React.ReactElement) {
    mountNode = document.createElement('div')
    document.body.appendChild(mountNode)
    root = createRoot(mountNode)
    act(() => {
      root!.render(element)
    })
  }

  it('constrains PlantStyleCustomizer within viewport height with a scrollable body and pinned footer', () => {
    const onSave = vi.fn()
    const onLandscapeViewChange = vi.fn()

    mount(
      <PlantStyleCustomizer
        open
        onClose={() => undefined}
        currentStyle={{ artStyle: 'watercolor' }}
        landscapeView="meadow"
        onLandscapeViewChange={onLandscapeViewChange}
        onSave={onSave}
      />,
    )

    const dialog = document.body.querySelector('[data-slot="dialog-content"]') as HTMLElement | null
    expect(dialog).toBeTruthy()
    expect(dialog!.className).toContain('flex')
    expect(dialog!.className).toContain('flex-col')
    expect(dialog!.className).toContain('max-h-[min(90dvh,calc(100dvh-2rem))]')
    expect(dialog!.className).toContain('overflow-hidden')

    const scrollBody = document.body.querySelector(
      '[data-testid="plant-style-scroll-body"]',
    ) as HTMLElement | null
    expect(scrollBody).toBeTruthy()
    expect(scrollBody!.className).toContain('min-h-0')
    expect(scrollBody!.className).toContain('flex-1')
    expect(scrollBody!.className).toContain('overflow-y-auto')
    expect(scrollBody!.textContent).toContain('Studio Ghibli')
    expect(scrollBody!.textContent).toContain('Photorealistic')
    expect(scrollBody!.textContent).toContain('2D garden view')

    const pixelBtn = Array.from(scrollBody!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pixel Art'),
    ) as HTMLButtonElement
    act(() => {
      pixelBtn.click()
    })

    const saveBtn = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Style'),
    ) as HTMLButtonElement
    expect(saveBtn.parentElement?.className).toContain('shrink-0')
    act(() => {
      saveBtn.click()
    })

    expect(onSave).toHaveBeenCalledWith({
      artStyle: 'pixel-art',
      customPromptHints: undefined,
    })
  })

  it('caps default DialogContent height to viewport with overflow-y-auto fallback', () => {
    mount(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Menu Dialog</DialogTitle>
          <DialogDescription>Viewport-safe dialog content</DialogDescription>
        </DialogContent>
      </Dialog>,
    )

    const dialog = document.body.querySelector('[data-slot="dialog-content"]') as HTMLElement | null
    expect(dialog).toBeTruthy()
    expect(dialog!.className).toContain('max-h-[calc(100dvh-2rem)]')
    expect(dialog!.className).toContain('overflow-y-auto')
  })

  it('renders GardenUnlocks as a flex-col dialog with an overflow-hidden min-h-0 ScrollArea', () => {
    mount(<GardenUnlocks open onClose={() => undefined} unlockState={undefined} />)

    const dialog = document.body.querySelector('[data-slot="dialog-content"]') as HTMLElement | null
    expect(dialog).toBeTruthy()
    expect(dialog!.className).toContain('flex')
    expect(dialog!.className).toContain('flex-col')
    expect(dialog!.className).toContain('max-h-[min(85dvh,calc(100dvh-2rem))]')

    const scrollArea = dialog!.querySelector('[data-slot="scroll-area"]') as HTMLElement | null
    expect(scrollArea).toBeTruthy()
    expect(scrollArea!.className).toContain('overflow-hidden')
    expect(scrollArea!.className).toContain('min-h-0')
    expect(scrollArea!.className).toContain('flex-1')
  })

  it('applies viewport max-width and max-height overflow guards to DropdownMenuContent and PopoverContent', () => {
    mount(
      <div>
        <DropdownMenu open>
          <DropdownMenuTrigger>Open menu</DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem>Plant Art Style</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Popover open>
          <PopoverTrigger>Open popover</PopoverTrigger>
          <PopoverContent>Popover body</PopoverContent>
        </Popover>
      </div>,
    )

    const dropdown = document.body.querySelector(
      '[data-slot="dropdown-menu-content"]',
    ) as HTMLElement | null
    expect(dropdown).toBeTruthy()
    expect(dropdown!.className).toContain('max-h-(--radix-dropdown-menu-content-available-height)')
    expect(dropdown!.className).toContain('max-w-[calc(100vw-1rem)]')
    expect(dropdown!.className).toContain('overflow-y-auto')

    const popover = document.body.querySelector(
      '[data-slot="popover-content"]',
    ) as HTMLElement | null
    expect(popover).toBeTruthy()
    expect(popover!.className).toContain('max-h-(--radix-popover-content-available-height)')
    expect(popover!.className).toContain('max-w-[calc(100vw-1rem)]')
    expect(popover!.className).toContain('overflow-y-auto')
  })
})
