import { ArrowUpRight } from 'lucide-react'
import { CHECKOUT_PATH } from '../../lib/checkoutPath'
import { addressOf } from '../../lib/route'
import { useAppStore } from '../../store/useAppStore'

const activities: Record<string, string> = {
  idea: 'idea', examples: 'examples', try: 'try-it', quiz: 'quiz-it', real: 'real-system', inside: 'inside',
}

export function CheckoutLink({ screen }: { screen: string }) {
  const address = useAppStore(state => state.lessonId === 'observability' ? addressOf(state) : null)
  if (!address || !activities[screen]) return null
  return (
    <a className="checkout-link" href={CHECKOUT_PATH + '?from=' + encodeURIComponent(address) + '#' + activities[screen]}>
      Checkout investigation <ArrowUpRight className="ic is-s" aria-hidden />
    </a>
  )
}
