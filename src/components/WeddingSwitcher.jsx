import { useId } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuth } from '../context/useAuth'
import weddings from '../data/weddings.json'

const OPTIONS = [
  { value: 'us', label: 'US' },
  { value: 'india', label: 'India' },
]

export default function WeddingSwitcher() {
  const { activeWedding, switchWedding, canSwitch, user } = useAuth()
  const weddingPillId = useId()

  if (!canSwitch || !user) return null

  const isIndia = activeWedding === 'india'
  const w = weddings[activeWedding]

  const toggle = val => switchWedding(val)

  return (
    <div
      className={`inline-flex flex-col rounded-sm border transition-all duration-700 px-3 py-2 min-w-[180px] ${
        isIndia
          ? 'bg-india-pill-bg border-amber-200/40 shadow-amber-soft'
          : 'bg-cream-dark border-gold/15 shadow-soft-sm'
      }`}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={activeWedding}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        >
          <p
            className={`text-xs font-heading font-medium leading-tight ${isIndia ? 'text-india-text' : 'text-charcoal'}`}
          >
            {w.label}
          </p>
          <p
            className={`text-[10px] leading-tight mt-0.5 ${isIndia ? 'text-india-text-muted' : 'text-charcoal-light/60'}`}
          >
            {w.date} &middot; {w.venue}
          </p>
        </motion.div>
      </AnimatePresence>

      <div
        className="flex items-center gap-1 mt-1.5 pt-1.5 border-t border-current/10"
        role="radiogroup"
        aria-label="Select wedding"
      >
        {OPTIONS.map(opt => {
          const isOn = activeWedding === opt.value
          return (
            <button
              type="button"
              key={opt.value}
              onClick={() => toggle(opt.value)}
              role="radio"
              aria-checked={isOn}
              aria-label={`${opt.label} wedding${isOn ? ' (selected)' : ''}`}
              className={`relative flex-1 text-[11px] tracking-widest uppercase rounded-sm py-2 transition-all duration-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                isOn
                  ? isIndia
                    ? 'bg-india-pill-active text-charcoal font-semibold'
                    : 'bg-sage-dark text-cream font-semibold'
                  : isIndia
                    ? 'text-india-text-muted/60 hover:text-india-text'
                    : 'text-charcoal-light/60 hover:text-charcoal'
              }`}
            >
              {isOn && (
                <motion.div
                  layoutId={`wedding-pill-${weddingPillId}`}
                  className={`absolute inset-0 rounded-sm transition-colors duration-700 ${
                    isIndia ? 'bg-india-pill-active' : 'bg-sage-dark'
                  }`}
                  transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                />
              )}
              <span className="relative z-10">{opt.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
