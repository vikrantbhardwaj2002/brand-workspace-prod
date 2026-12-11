// Campaign money metrics: the backend (campaign API, Influencer Performance reports) and the
// frontend (page totals) use these, so a number means the same everywhere.

// Cost per redeemed order = total cost ÷ redeemed coupons (completed coupon orders), in ₹, 2 decimals.
// null when nothing is redeemed yet (no orders → no cost per order, not ₹0).
// The Top Campaigns SQL ranks by the same formula (services/performance.js, RANKINGS).
export function costPerRedeemedOrder(totalCost, redeemed) {
  const orders = Number(redeemed);
  if (!(orders > 0)) return null;
  return Math.round(((Number(totalCost) || 0) / orders) * 100) / 100;
}
