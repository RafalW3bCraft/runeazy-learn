import { PRODUCT_IDS } from '../../lib/products'

export { PRODUCT_IDS }

export { useHomeView, type HomeView, type Place } from '../../lib/homePlace'
import { useHomeView, type Place } from '../../lib/homePlace'

/** Open a place on home from anywhere (a subject, a product in its place, Build a cloud, the cases): one move. */
export function openPlace(to: { subject?: string; place?: Place; item?: string; cases?: boolean }, navigate: (r: object) => void) {
  useHomeView.getState().set(to.cases ? { view: 'cases' } : to.place ? { view: 'software', place: to.place, item: to.item } : { view: 'topics', subject: to.subject })
  navigate({})
  if (typeof document !== 'undefined') document.querySelector('.bts-page')?.scrollTo({ top: 0 })
}
