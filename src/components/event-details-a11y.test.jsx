import { render, screen } from '@testing-library/react'
import { vi, describe, it, expect, beforeEach } from 'vitest'
import React from 'react'

vi.mock('framer-motion', () => ({
  motion: new Proxy(
    {},
    {
      get: (target, prop) => {
        if (prop === 'useInView') return () => true
        return ({ children, ...props }) => {
          const {
            initial,
            animate,
            exit,
            whileHover,
            whileTap,
            variants,
            transition,
            layoutId,
            onAnimationComplete,
            ...rest
          } = props
          const tag = typeof prop === 'string' ? prop : 'div'
          return React.createElement(tag, rest, children)
        }
      },
    },
  ),
  AnimatePresence: ({ children }) => <>{children}</>,
  useInView: () => true,
}))

vi.mock('./WeddingSwitcher', () => ({ default: () => null }))

const mockUseAuth = vi.fn()
vi.mock('../context/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}))

import EventDetails from './EventDetails'

function authBoth(wedding) {
  return {
    activeWedding: wedding,
    user: { role: 'bride', weddings: ['us', 'india'] },
    canSwitch: true,
    switchWedding: vi.fn(),
  }
}

describe('EventDetails — selected-wedding contrast (a11y)', () => {
  beforeEach(() => mockUseAuth.mockReset())

  it('US selected uses readable cream text on a dark sage pill', () => {
    mockUseAuth.mockReturnValue(authBoth('us'))
    render(<EventDetails />)
    const selected = screen.getByLabelText('US wedding (selected)')
    expect(selected.getAttribute('aria-checked')).toBe('true')
    expect(selected.className).toContain('text-cream')
    expect(selected.className).toContain('font-semibold')
    const pill = selected.querySelector('div')
    expect(pill.className).toContain('bg-sage-dark')
    // the other option is not selected
    expect(screen.getByLabelText('India wedding').getAttribute('aria-checked')).toBe('false')
  })

  it('India selected uses dark readable text on the light tan pill', () => {
    mockUseAuth.mockReturnValue(authBoth('india'))
    render(<EventDetails />)
    const selected = screen.getByLabelText('India wedding (selected)')
    expect(selected.getAttribute('aria-checked')).toBe('true')
    expect(selected.className).toContain('text-charcoal')
    expect(selected.className).toContain('font-semibold')
    expect(selected.querySelector('div').className).toContain('bg-india-pill-active')
    expect(screen.getByLabelText('US wedding').getAttribute('aria-checked')).toBe('false')
  })

  it('exposes a radiogroup for the wedding switcher', () => {
    mockUseAuth.mockReturnValue(authBoth('us'))
    render(<EventDetails />)
    expect(screen.getByRole('radiogroup', { name: 'Select wedding' })).toBeTruthy()
  })
})

describe('EventDetails — heading is not clipped (regression)', () => {
  it('keeps the anti-clipping top padding and single-line guard', () => {
    mockUseAuth.mockReturnValue(authBoth('us'))
    render(<EventDetails />)
    const h2 = screen.getByText('Event Details')
    expect(h2.className).toContain('pt-1')
    expect(h2.className).toContain('whitespace-nowrap')
  })
})
