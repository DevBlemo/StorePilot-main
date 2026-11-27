/**
 * Loyalty points are switched off for every business.
 *
 * Points were being earned on every sale with a customer attached, whether
 * or not a shop had chosen to run a loyalty scheme, and the till offered to
 * redeem them as a discount. With this off: no points are earned, redeemed
 * or reversed, and the loyalty screens are hidden.
 *
 * Nothing is deleted. Customers' existing balances and the points history
 * stay in the database, and setting this to true brings the whole feature
 * back (settings page, till, customer pages) as it was.
 */
export const LOYALTY_ENABLED = false;
