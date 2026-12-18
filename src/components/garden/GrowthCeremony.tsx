import { useEffect, useId, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useReducedMotion } from '@/hooks/useReducedMotion'

const MG_GROW_EASE = [0.34, 1.56, 0.64, 1] as const

const MOTES = [
  { cx: -12, delay: 0.1, dx: -5 },
  { cx: -4, delay: 0.55, dx: -2 },
  { cx: 5, delay: 0.3, dx: 3 },
  { cx: 13, delay: 0.85, dx: 6 },
] as const

export interface GrowthCeremonyProps {
  active: boolean
  rim: string
  glow: string
  onComplete?: () => void
  children?: ReactNode
}

export function GrowthCeremony({ active, rim, glow, onComplete, children }: GrowthCeremonyProps) {
  const reducedMotion = useReducedMotion()
  const beamId = useId().replace(/:/g, '')

  useEffect(() => {
    if (active && reducedMotion) {
      onComplete?.()
    }
  }, [active, reducedMotion, onComplete])

  const growKeyframes = reducedMotion
    ? { scaleX: 1, scaleY: 1 }
    : { scaleX: [0.55, 0.97, 1.02, 1], scaleY: [0.06, 1.09, 0.96, 1] }

  const growTransition = reducedMotion
    ? { duration: 0 }
    : {
        duration: 0.9,
        ease: MG_GROW_EASE,
        times: [0, 0.55, 0.78, 1],
      }

  return (
    <>
      <AnimatePresence>
        {active ? (
          <motion.g
            key="planted-seed-beacon"
            data-testid="planted-seed-beacon"
            aria-hidden="true"
            style={{ pointerEvents: 'none', willChange: 'opacity' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.15 : 0.65, ease: 'easeOut' }}
          >
            <defs>
              <linearGradient id={`mgBeam-${beamId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={glow} stopOpacity="0" />
                <stop offset="55%" stopColor={glow} stopOpacity="0.22" />
                <stop offset="100%" stopColor={rim} stopOpacity="0.46" />
              </linearGradient>
            </defs>

            {/* Tapered light beam descending onto the planted seed */}
            <motion.polygon
              points="-20,-152 20,-152 7,2 -7,2"
              fill={`url(#mgBeam-${beamId})`}
              animate={
                reducedMotion
                  ? { opacity: 0.7 }
                  : { opacity: [0.45, 0.92, 0.55, 0.85, 0.45] }
              }
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { duration: 2.8, repeat: Infinity, ease: 'easeInOut' }
              }
            />

            {/* Soft luminous ground halo centered on the seed */}
            <ellipse
              cx={0}
              cy={2}
              rx={22}
              ry={7}
              fill={glow}
              opacity={0.28}
              style={{ filter: 'blur(4px)' }}
            />

            {/* Concentric ripples radiating from the planted seed */}
            {reducedMotion ? (
              <ellipse
                cx={0}
                cy={2}
                rx={24}
                ry={8}
                fill="none"
                stroke={glow}
                strokeWidth={1.6}
                opacity={0.8}
              />
            ) : (
              [0, 0.75].map((delay) => (
                <motion.ellipse
                  key={delay}
                  cx={0}
                  cy={2}
                  rx={16}
                  ry={5.5}
                  fill="none"
                  stroke={glow}
                  strokeWidth={1.7}
                  style={{ transformBox: 'fill-box', transformOrigin: 'center', willChange: 'transform, opacity' }}
                  initial={{ scale: 0.35, opacity: 0.95 }}
                  animate={{ scale: 2.8, opacity: 0 }}
                  transition={{
                    duration: 1.5,
                    delay,
                    repeat: Infinity,
                    ease: 'easeOut',
                  }}
                />
              ))
            )}

            {/* Animated downward beacon pointer aimed straight at the seed */}
            <motion.g
              style={{ willChange: 'transform' }}
              animate={
                reducedMotion
                  ? { y: 0 }
                  : { y: [0, 9, 0] }
              }
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { duration: 1.15, repeat: Infinity, ease: 'easeInOut' }
              }
            >
              <line
                x1={0}
                y1={-70}
                x2={0}
                y2={-36}
                stroke={glow}
                strokeWidth={1.8}
                strokeLinecap="round"
                opacity={0.9}
              />
              <path
                d="M -9 -46 L 0 -35 L 9 -46"
                fill="none"
                stroke={glow}
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M 0 -78 L 4.5 -71 L 0 -64 L -4.5 -71 Z"
                fill="#fff6e0"
                stroke={glow}
                strokeWidth={1}
              />
              <rect
                x={-34}
                y={-106}
                width={68}
                height={20}
                rx={10}
                fill="#120e18"
                fillOpacity={0.86}
                stroke={glow}
                strokeOpacity={0.75}
                strokeWidth={1}
              />
              <text
                x={0}
                y={-92.5}
                textAnchor="middle"
                fill="#fff5e4"
                fontSize={10}
                fontWeight={600}
                letterSpacing={0.4}
                style={{ fontFamily: 'Space Grotesk, system-ui, sans-serif' }}
              >
                New seed
              </text>
            </motion.g>

            {/* Rising starlight motes */}
            {!reducedMotion
              ? MOTES.map((mote) => (
                  <motion.circle
                    key={mote.cx}
                    cx={mote.cx}
                    cy={-4}
                    r={1.9}
                    fill="#fff4dc"
                    style={{ willChange: 'transform, opacity' }}
                    initial={{ y: 0, x: 0, opacity: 0 }}
                    animate={{ y: -44, x: mote.dx, opacity: [0, 0.95, 0] }}
                    transition={{
                      duration: 1.65,
                      delay: mote.delay,
                      repeat: Infinity,
                      ease: 'easeOut',
                    }}
                  />
                ))
              : null}
          </motion.g>
        ) : null}
      </AnimatePresence>

      <motion.g
        style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}
        initial={reducedMotion ? false : { scaleX: 0.55, scaleY: 0.06 }}
        animate={active ? growKeyframes : { scaleX: 1, scaleY: 1 }}
        transition={growTransition}
        onAnimationComplete={() => {
          if (active && !reducedMotion) onComplete?.()
        }}
      >
        {children}
      </motion.g>
    </>
  )
}
