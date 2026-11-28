export const CHECKOUT_PATH = '/learn/topic/observability/checkout-case'
export const isCheckoutPath = (pathname: string) => pathname.replace(/\/$/, '') === CHECKOUT_PATH
