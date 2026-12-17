import { useId, useState } from 'react'
import type { Candle } from '@/lib/types'
import { computeCandleWaterPoint, todayLocalIsoDate } from '@/lib/garden/sanctuary-placement'

interface RemembranceCandlesPanelProps {
  candles: Candle[]
  onLight: (candle: Omit<Candle, 'id'>) => void
  onExtinguish: (id: string) => void
  onClose?: () => void
}

export function RemembranceCandlesPanel({
  candles,
  onLight,
  onExtinguish,
  onClose,
}: RemembranceCandlesPanelProps) {
  const dateInputId = useId()
  const noteInputId = useId()
  const [candleDate, setCandleDate] = useState(() => todayLocalIsoDate())
  const [candleNote, setCandleNote] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const lightCandle = () => {
    const cleanDate = candleDate.trim()
    if (!cleanDate) {
      setValidationError('Choose a remembrance date before lighting a candle.')
      return
    }
    setValidationError(null)
    const note = candleNote.trim().slice(0, 80)
    const { x, y } = computeCandleWaterPoint(cleanDate, note, candles)
    onLight({ date: cleanDate, note, x, y })
    setCandleNote('')
  }

  return (
    <div className="mg-garden-dock-panel max-h-[min(70vh,520px)] overflow-y-auto p-4 font-sans space-y-3">
      <div className="space-y-1">
        <div className="flex w-full items-center gap-2">
          {import.meta.env.DEV ? (
            <span className="rounded-md border border-[#ffd88a]/35 bg-[#ffd88a]/15 px-2 py-0.5 font-mono text-xs text-[#ffd88a]">
              6a
            </span>
          ) : null}
          <h3 className="text-lg font-semibold text-[#faf4ec]">Light a memorial candle</h3>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="ml-auto flex min-h-9 min-w-9 items-center justify-center rounded-md text-sm text-[#f0e7da]/75 hover:bg-[#f0e7da]/10 hover:text-[#faf4ec]"
              aria-label="Close memorial candles panel"
            >
              ✕
            </button>
          ) : null}
        </div>
        <p className="text-xs italic text-[#f0e7da]/75">
          Float a candle on the water in memory of a life. Notes stay strictly private on your device.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <div className="flex flex-col gap-1">
            <label htmlFor={dateInputId} className="sr-only">
              Remembrance date
            </label>
            <input
              id={dateInputId}
              type="date"
              value={candleDate}
              onChange={(e) => {
                setCandleDate(e.target.value)
                if (validationError) setValidationError(null)
              }}
              aria-invalid={validationError ? true : undefined}
              className="mg-garden-dock-input min-h-11 color-scheme-dark"
            />
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor={noteInputId} className="sr-only">
              In memory of
            </label>
            <input
              id={noteInputId}
              type="text"
              value={candleNote}
              onChange={(e) => setCandleNote(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && lightCandle()}
              maxLength={80}
              placeholder="in memory of… (optional, kept private)"
              className="mg-garden-dock-input min-h-11 w-full"
            />
          </div>
        </div>

        {validationError ? (
          <p role="alert" className="text-xs text-[#ffb4a2]">
            {validationError}
          </p>
        ) : null}

        <button
          type="button"
          onClick={lightCandle}
          data-testid="light-memorial-candle-submit"
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-[#ffd88a]/55 bg-[#ffd88a]/22 px-5 text-sm font-semibold tracking-wide text-[#ffebb8] transition-colors hover:bg-[#ffd88a]/32 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffd88a]/75"
        >
          Light a candle on the water
        </button>
      </div>

      {candles.length > 0 ? (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap gap-2 items-center">
            {[...candles]
              .sort((a, b) => (a.date < b.date ? -1 : 1))
              .map((cd) => (
                <div
                  key={cd.id}
                  className="flex items-center gap-2 rounded-full border border-[#ffd88a]/28 bg-[#0d0913]/65 pl-3 pr-1.5 py-1"
                >
                  <div className="h-2 w-2 shrink-0 rounded-full bg-[#ffd88a] shadow-[0_0_8px_2px_rgba(255,216,138,0.55)]" />
                  <span className="text-xs text-[#faf4ec]">
                    <span className="font-mono text-[#f0e7da]/75">{cd.date}</span>
                    {cd.note ? <span className="ml-1.5 italic text-[#faf4ec]/90">{cd.note}</span> : null}
                  </span>
                  <button
                    type="button"
                    onClick={() => onExtinguish(cd.id)}
                    className="flex min-h-8 min-w-8 items-center justify-center rounded-full text-xs text-[#f0e7da]/60 hover:bg-white/10 hover:text-[#faf4ec]"
                    aria-label={`Extinguish candle${cd.note ? ` for ${cd.note}` : ` from ${cd.date}`}`}
                    title="Extinguish candle"
                  >
                    ✕
                  </button>
                </div>
              ))}
          </div>
          <p className="text-xs italic text-[#f0e7da]/65">
            {candles.length} candle{candles.length === 1 ? '' : 's'} floating on the water
          </p>
        </div>
      ) : null}
    </div>
  )
}
