export const tiers = [
  {id: 1, rate: 12, days: 12, min: 12, max: 1200, referrals: 0},
  {id: 2, rate: 15, days: 15, min: 50, max: 1500, referrals: 5},
  {id: 3, rate: 20, days: 20, min: 200, max: 2500, referrals: 10}
];

export const percentageOfCents = (amount, rate) => Math.floor(amount * rate / 100);
