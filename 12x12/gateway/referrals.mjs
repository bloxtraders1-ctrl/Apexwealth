import {isReferralId,isLegacyReferral} from '../dist/referral.js';

export async function canRefer(read,id){
 return Boolean(await read(`SELECT 1 AS eligible FROM wallet_plans WHERE user_id=? UNION ALL
  SELECT 1 FROM receipts WHERE user_id=? AND stage='active' LIMIT 1`,id,id));
}

export async function resolveReferrer(read,investor,{referral,legacyReferral}){
 if(isReferralId(referral)&&referral!==investor&&await canRefer(read,referral))return referral;
 if(!isLegacyReferral(legacyReferral))return null;
 const receipt=await read("SELECT user_id FROM receipts WHERE receiver=? COLLATE NOCASE AND stage='active'",legacyReferral);
 return receipt?.user_id!==investor?receipt?.user_id||null:null;
}

export const directReferralsCte=`WITH funded AS (
 SELECT DISTINCT investor FROM wallet_funded_referrals WHERE sponsor=?1
), direct AS (
 SELECT id FROM login_accounts WHERE referred_by=?1 AND id<>?1
 UNION SELECT investor FROM funded WHERE investor<>?1
)`;

export function directReferralTotals(read,id){
 return read(directReferralsCte+`SELECT COUNT(*) AS total,COUNT(f.investor) AS funded
  FROM direct d LEFT JOIN funded f ON f.investor=d.id`,id);
}
