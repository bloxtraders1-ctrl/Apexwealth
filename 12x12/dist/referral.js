export const referralRates = { first: 12, payday: 1 };

export const isReferralId = value => typeof value === 'string' && /^[a-z0-9-]{3,80}$/i.test(value);
export const isLegacyReferral = value => typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value);

export function rememberReferral(search = location.search) {
 const query = new URLSearchParams(search);
 const referral = query.get('r'), legacy = query.get('ref');
 if(isReferralId(referral))sessionStorage.setItem('apex-wallet-referral',referral);
 if(isLegacyReferral(legacy))sessionStorage.setItem('apex-ref',legacy);
}

export function referralParams() {
 return {
  referral:sessionStorage.getItem('apex-wallet-referral'),
  legacyReferral:sessionStorage.getItem('apex-ref')
 };
}
