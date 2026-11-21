import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { startLoginAttempt, failLogin } from '../utils/login-events'

function sanitize(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '')
}

function readInviteCode(pathname) {
  const m = String(pathname || '').match(/^\/invite\/([^/]+)/)
  if (!m) return ''
  let raw = m[1]
  try {
    raw = decodeURIComponent(raw)
  } catch {
    // keep raw
  }
  return sanitize(raw)
}

function scrollToTarget(hash) {
  const id = String(hash || '')
    .replace(/^#/, '')
    .trim()
  const target = id ? document.getElementById(id) : null
  if (target) {
    target.scrollIntoView({ behavior: 'smooth' })
  } else {
    const hero = document.getElementById('hero')
    if (hero) hero.scrollIntoView({ behavior: 'smooth' })
  }
}

/**
 * Handles /invite/<code> and /invite/<code>/#slug.
 *
 * - Already signed in? Skip the code check, drop the code, follow the slug.
 * - Otherwise verify the code against the server, persist the profile on this
 *   device, replace the URL with the slug (code removed), then scroll.
 * - Invalid/too-short code? Shake, offer the other sign-in methods + contact,
 *   and if the initials match a single guest, pre-select them.
 */
export default function InviteGate() {
  const { user, signInFromInvite, setShowAuthModal, setAuthMode, setPrefillGuest } = useAuth()
  const code = useMemo(() => readInviteCode(window.location.pathname), [])
  const hashRef = useRef(window.location.hash)
  const [status, setStatus] = useState('verifying') // verifying | error
  const [message, setMessage] = useState('')
  const [shakeKey, setShakeKey] = useState(0)
  const started = useRef(false)

  const finish = () => {
    const hash = hashRef.current
    const clean = '/' + (hash || '')
    window.history.replaceState({}, '', clean)
  }

  useEffect(() => {
    if (started.current) return
    started.current = true

    // Already signed in: no need to re-check the code — just follow the slug.
    if (user) {
      finish()
      const id = setTimeout(() => scrollToTarget(hashRef.current), 250)
      return () => clearTimeout(id)
    }

    if (!code || code.length < 6) {
      const id = setTimeout(() => {
        setStatus('error')
        setMessage(
          code ? 'That invite link looks incomplete.' : 'This invite link is missing its code.',
        )
        setShakeKey(k => k + 1)
      }, 0)
      return () => clearTimeout(id)
    }

    let cancelled = false
    startLoginAttempt('invite')
    ;(async () => {
      try {
        const res = await fetch(`/api/invite/${encodeURIComponent(code)}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        })
        const data = await res.json().catch(() => ({}))
        if (cancelled) return

        if (data.found && data.guest) {
          signInFromInvite(data.guest)
          finish()
          setStatus('done')
          const id = setTimeout(() => scrollToTarget(hashRef.current), 350)
          return () => clearTimeout(id)
        }

        // Not found — pre-select the guest if the initials point to one person.
        if (data.suggestion && setPrefillGuest) {
          setPrefillGuest({
            id: data.suggestion.guestId,
            firstName: data.suggestion.firstName,
            lastName: data.suggestion.lastName,
          })
        }
        setStatus('error')
        setMessage(
          data.reason === 'too_short'
            ? 'That invite code is too short.'
            : "We couldn't match that invite link to a guest.",
        )
        failLogin('invite', { detail: data.reason || 'no_match' })
        setShakeKey(k => k + 1)
      } catch {
        if (cancelled) return
        setStatus('error')
        setMessage('We could not verify your invite right now. Please try again.')
        failLogin('invite', { detail: 'network_error' })
        setShakeKey(k => k + 1)
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  useEffect(() => {
    if (status === 'done' && user) {
      const id = setTimeout(() => scrollToTarget(hashRef.current), 350)
      return () => clearTimeout(id)
    }
  }, [status, user])

  if (status === 'done') return null

  const openFallback = () => {
    if (setAuthMode) setAuthMode('signin')
    setShowAuthModal(true)
  }

  const openContact = () => {
    window.dispatchEvent(
      new CustomEvent('pending-contact-msg', {
        detail: {
          reason: 'login',
          message:
            "I'm trying to use my invite link but it isn't working. Please help me get access.",
        },
      }),
    )
    const el = document.getElementById('contact')
    if (el) el.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-cream/95 backdrop-blur-sm px-6"
      role="status"
      aria-live="polite"
    >
      {status === 'verifying' ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="w-10 h-10 border-2 border-gold border-t-transparent rounded-full animate-spin" />
          <p className="font-heading text-xl text-charcoal">Verifying your invite…</p>
        </div>
      ) : (
        <div
          key={shakeKey}
          className="animate-shake w-full max-w-md bg-cream border border-sage/25 rounded-sm shadow-lg p-6 text-center"
        >
          <h2 className="font-heading text-2xl text-charcoal mb-2">
            We couldn&rsquo;t sign you in
          </h2>
          <p className="text-sm text-charcoal-light/80 leading-relaxed">{message}</p>
          <p className="text-xs text-charcoal-light/60 mt-2">
            Try the link again, or use another sign-in method below.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={openFallback}
              className="w-full py-3 border border-sage/40 bg-white rounded-sm text-xs tracking-widest uppercase text-charcoal hover:bg-sage-fog transition-colors"
            >
              Use another sign-in method
            </button>
            <button
              type="button"
              onClick={openContact}
              className="w-full py-2.5 text-[10px] tracking-widest uppercase text-charcoal-light/60 hover:text-charcoal transition-colors"
            >
              Having trouble? Contact us
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
