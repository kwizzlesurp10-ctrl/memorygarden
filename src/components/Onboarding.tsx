import { useState } from 'react'
import type { GardenLandscapeView } from '@/lib/types'
import { GardenViewPicker } from '@/components/garden/GardenViewPicker'
import { ONBOARDING_DEFAULT_LANDSCAPE_VIEW } from '@/lib/garden/landscape-view'
import { motion, AnimatePresence } from 'framer-motion'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Plant, Drop, Sparkle, Tree } from '@phosphor-icons/react'

interface OnboardingProps {
  open: boolean
  onComplete: (landscapeView?: GardenLandscapeView) => void
}

const steps = [
  {
    icon: Tree,
    title: 'Welcome to MemoryGarden',
    description: 'A peaceful space to plant and nurture your most precious memories. Unlike traditional photo albums, your memories here will grow, evolve, and reveal new connections over time.',
  },
  {
    icon: Plant,
    title: 'Plant Your Memories',
    description: 'Each memory starts as a small seed. Add a photo, write a few sentences, and choose when it happened. Your memory will sprout and begin its journey.',
  },
  {
    icon: Drop,
    title: 'Tend & Reflect',
    description: 'Visit your memories to watch them grow. Add reflections, see how your feelings have changed, and let your plants mature from buds to blooms to evergreens.',
  },
  {
    icon: Sparkle,
    title: 'Discover Connections',
    description: 'The garden\'s AI will help you see patterns and connections between memories you might not notice. Ask questions, receive gentle reflections, and explore your life\'s tapestry.',
  },
  {
    icon: Tree,
    title: 'Choose Your Vista',
    description: 'Pick how your 2D garden greets you. You can change this anytime from plant style settings or the garden toolbar.',
  },
]

const VIEW_STEP_INDEX = 4

export function Onboarding({ open, onComplete }: OnboardingProps) {
  const [currentStep, setCurrentStep] = useState(0)
  const [landscapeView, setLandscapeView] = useState<GardenLandscapeView>(ONBOARDING_DEFAULT_LANDSCAPE_VIEW)

  const handleNext = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep((prev) => prev + 1)
    } else {
      onComplete(landscapeView)
    }
  }

  const handlePrev = () => {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1)
    }
  }

  const step = steps[currentStep]
  const Icon = step.icon

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      onComplete(landscapeView)
    }
  }

  const handleEscapeKeyDown = (event: { preventDefault: () => void }) => {
    event.preventDefault()
    onComplete(landscapeView)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-lg [&>button]:min-h-8 [&>button]:min-w-8 [&>button]:size-8"
        onEscapeKeyDown={handleEscapeKeyDown}
      >
        <DialogTitle className="sr-only">Onboarding</DialogTitle>
        <DialogDescription className="sr-only">Information about how to use Memory Garden.</DialogDescription>
        <AnimatePresence mode="wait">
          <motion.div
            key={currentStep}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="flex flex-col items-center text-center space-y-6 py-8"
          >
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
              className="w-24 h-24 rounded-full bg-primary/10 flex items-center justify-center"
            >
              <Icon size={48} weight="duotone" className="text-primary" />
            </motion.div>

            <div className="space-y-3">
              <h2 className="text-2xl font-bold">{step.title}</h2>
              <p className="text-muted-foreground leading-relaxed max-w-md">
                {step.description}
              </p>
              {currentStep === VIEW_STEP_INDEX ? (
                <GardenViewPicker
                  layout="cards"
                  value={landscapeView}
                  onChange={setLandscapeView}
                  className="w-full max-w-md text-left"
                />
              ) : null}
            </div>

            <div className="flex gap-2 pt-4">
              {steps.map((_, index) => (
                <div
                  key={index}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    index === currentStep
                      ? 'w-8 bg-primary'
                      : index < currentStep
                      ? 'w-1.5 bg-primary/50'
                      : 'w-1.5 bg-border'
                  }`}
                />
              ))}
            </div>

            <div className="flex gap-3 w-full pt-4">
              {currentStep > 0 ? (
                <Button variant="outline" onClick={handlePrev} className="min-h-11 flex-1">
                  Back
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => onComplete(landscapeView)}
                  className="min-h-11 flex-1 text-muted-foreground"
                >
                  Skip to garden
                </Button>
              )}
              <Button onClick={handleNext} className="min-h-11 flex-1">
                {currentStep < steps.length - 1 ? 'Next' : 'Begin Your Garden'}
              </Button>
            </div>
            {currentStep > 0 && currentStep < steps.length - 1 ? (
              <button
                type="button"
                onClick={() => onComplete(landscapeView)}
                className="min-h-11 px-3 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Skip intro
              </button>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </DialogContent>
    </Dialog>
  )
}
