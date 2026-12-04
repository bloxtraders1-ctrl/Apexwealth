import {check} from './chain.mjs';
import {directReferralsCte,directReferralTotals} from './referrals.mjs';

const pageSize=20;
const accountIds=`SELECT id FROM login_accounts
 UNION SELECT user_id FROM wallet_profiles
 UNION SELECT user_id FROM wallet_plans
 UNION SELECT user_id FROM receipts
 UNION SELECT user_id FROM manual_payments
 UNION SELECT user_id FROM manual_quotes`;
const accountFields=`ids.id,a.username,a.email,a.created_at,w.display_name,COALESCE(c.held,0) AS held`;
const accountJoins=`FROM ids LEFT JOIN login_accounts a ON a.id=ids.id
 LEFT JOIN manual_account_controls c ON c.user_id=ids.id
 LEFT JOIN wallet_profiles w ON w.user_id=ids.id`;
const statuses={
 affiliates:['funded','unfunded'],
 deposits:['pending','approved','rejected'],
 investments:['active','completed','review','created','refunded','refund-requested','archived'],
 withdrawals:['pending','processing','broadcasting','sent','completed','rejected','cancelled','review']
};
const page=(rows,offset)=>({rows:rows.slice(0,pageSize),offset,next:rows.length>pageSize?offset+pageSize:null});

function day(value){
 if(!value)return null;
 check(/^\d{4}-\d{2}-\d{2}$/.test(value),'Use a date in YYYY-MM-DD format.');
 const timestamp=Date.parse(value);
 check(Number.isFinite(timestamp)&&new Date(timestamp).toISOString().slice(0,10)===value,'Choose a valid date.');
 return timestamp/1000;
}

function filters(params,view){
 const offset=Number(params.get('offset')||0);
 check(Number.isSafeInteger(offset)&&offset>=0,'Choose a valid page.');
 const from=day(params.get('from')), through=day(params.get('through'));
 check(from===null||through===null||from<=through,'The end date must follow the start date.');
 const status=params.get('status')||'';
 check(!status||statuses[view]?.includes(status),'Choose a valid status.');
 return {offset,from,until:through===null?null:through+86400,status};
}

export function userActivity({read,all}){
 return {
  async users(params){
   const {offset}=filters(params);
   const q=(params.get('q')||'').trim().slice(0,180).toLowerCase();
   const rows=await all(`WITH ids AS (${accountIds})
    SELECT ${accountFields} ${accountJoins}
    WHERE ?='' OR instr(lower(ids.id),?)>0 OR instr(lower(COALESCE(a.username,'')),?)>0
     OR instr(lower(COALESCE(a.email,'')),?)>0 OR instr(lower(COALESCE(w.display_name,'')),?)>0
    ORDER BY ids.id LIMIT ? OFFSET ?`,q,q,q,q,q,pageSize+1,offset);
   return page(rows,offset);
  },
  async user(params){
   const id=params.get('id'), view=params.get('view')||'overview';
   check(typeof id==='string'&&id.length>0&&id.length<=180,'Choose a user.');
   check(view==='overview'||Object.hasOwn(statuses,view),'Choose an activity tab.');
   const {offset,from,until,status}=filters(params,view);
   const account=await read(`WITH ids AS (${accountIds})
    SELECT ${accountFields},
     COALESCE(a.referred_by,(SELECT sponsor FROM wallet_funded_referrals WHERE investor=ids.id LIMIT 1)) AS referrer_id,
     CASE WHEN EXISTS(SELECT 1 FROM wallet_plans WHERE user_id=ids.id)
       OR EXISTS(SELECT 1 FROM receipts WHERE user_id=ids.id AND stage='active') THEN ids.id END AS referral_code
    ${accountJoins} WHERE ids.id=?`,id);
   check(account,'Cashier user not found.',404);

   if(view==='overview'){
    const [totals,referrer,referrals]=await Promise.all([
     read(`SELECT
      (SELECT COALESCE(SUM(delta),0) FROM wallet_cash_journal WHERE user_id=?1) AS balance,
      (SELECT COALESCE(SUM(delta),0) FROM manual_ledger WHERE user_id=?1 AND event='credit') AS approved_deposits,
      (SELECT COALESCE(SUM(amount),0) FROM manual_payments WHERE user_id=?1 AND kind='withdrawal' AND status='completed') AS completed_withdrawals,
      (SELECT COALESCE(SUM(w.amount),0) FROM withdrawals w JOIN receipts r ON r.id=w.receipt WHERE r.user_id=?1 AND w.stage='paid') AS base_withdrawals,
      (SELECT COALESCE(SUM(delta),0) FROM wallet_plan_credits WHERE user_id=?1 AND event='referral reward') AS referral_commissions`,id),
     account.referrer_id?read('SELECT id,username,email FROM login_accounts WHERE id=?',account.referrer_id):null,
     directReferralTotals(read,id)
    ]);
    return {account,totals,referrer,referrals};
   }

   const args=[id,from,until,status,pageSize+1,offset];
   const rowFilter=`(?2 IS NULL OR created>=?2) AND (?3 IS NULL OR created<?3) AND (?4='' OR status=?4)`;
   const limit='ORDER BY created DESC,id DESC LIMIT ?5 OFFSET ?6';

   if(view==='affiliates'){
    const [rows,referrals]=await Promise.all([
     all(directReferralsCte+`, affiliates AS (
     SELECT d.id,a.username,a.email,a.created_at AS created,w.display_name,
      CASE WHEN f.investor IS NULL THEN 'unfunded' ELSE 'funded' END AS status
     FROM direct d LEFT JOIN funded f ON f.investor=d.id
     LEFT JOIN login_accounts a ON a.id=d.id LEFT JOIN wallet_profiles w ON w.user_id=d.id
    ), selected AS (
     SELECT * FROM affiliates WHERE ${rowFilter} ${limit}
    )
    SELECT selected.*,
     (SELECT COALESCE(SUM(delta),0) FROM manual_ledger WHERE user_id=selected.id AND event='credit') AS approved_deposits,
     (SELECT amount FROM (
       SELECT amount,created FROM wallet_plans WHERE user_id=selected.id
       UNION ALL SELECT amount/10000.0,created FROM receipts WHERE user_id=selected.id AND stage='active'
     ) ORDER BY created LIMIT 1) AS first_investment,
     (SELECT COALESCE(SUM(c.delta),0) FROM wallet_plan_credits c JOIN wallet_plans p ON p.id=c.request_id
      WHERE c.user_id=?1 AND c.event='referral reward' AND p.sponsor=?1 AND p.user_id=selected.id) AS commissions
    FROM selected ORDER BY created DESC,id DESC`,...args),
     directReferralTotals(read,id)
    ]);
    return {account,referrals,...page(rows,offset)};
   }

   if(view==='deposits'){
    const [rows,totals]=await Promise.all([
     all(`WITH deposits AS (
      SELECT p.id,p.amount,p.status,p.created,p.tx,q.asset,q.crypto,q.network,
       CASE WHEN p.status='approved' THEN p.updated END AS approved_at,
       CASE WHEN p.status='approved' THEN p.credit END AS credit,
       CASE WHEN p.status='approved' AND p.credit<p.amount THEN p.note END AS adjustment_reason
      FROM manual_payments p JOIN manual_quotes q ON q.id=p.id WHERE p.user_id=?1 AND p.kind='deposit'
     ) SELECT * FROM deposits WHERE ${rowFilter} ${limit}`,...args),
     read(`SELECT COALESCE(SUM(CASE WHEN p.status='approved' THEN l.delta END),0) AS approved_amount,
       COUNT(CASE WHEN p.status='approved' THEN 1 END) AS approved_count,
       COUNT(CASE WHEN p.status='pending' THEN 1 END) AS pending_count,
       COUNT(CASE WHEN p.status='rejected' THEN 1 END) AS rejected_count
      FROM manual_payments p LEFT JOIN manual_ledger l ON l.request_id=p.id AND l.event='credit'
      WHERE p.user_id=?1 AND p.kind='deposit' AND (?2 IS NULL OR p.created>=?2) AND (?3 IS NULL OR p.created<?3)`,id,from,until)
    ]);
    return {account,totals,...page(rows,offset)};
   }

   const history=view==='investments'?`
    SELECT id,plan_id,amount,created,'wallet' AS source,
     CASE WHEN credits_due=days THEN 'completed' ELSE 'active' END AS status,
     daily*credits_due AS credits, next_credit_at
    FROM wallet_plan_schedule WHERE user_id=?1
    UNION ALL SELECT id,plan_id,amount/10000.0,created,'base',stage,NULL,NULL
    FROM receipts WHERE user_id=?1`:`
    SELECT p.id,p.amount,p.fee,p.created,p.status,p.tx,q.asset,q.network,'wallet' AS source
    FROM manual_payments p JOIN manual_quotes q ON q.id=p.id WHERE p.user_id=?1 AND p.kind='withdrawal'
    UNION ALL SELECT w.id,w.amount/10000.0,0,w.created,CASE WHEN w.stage='paid' THEN 'completed' ELSE w.stage END,
     NULL,'usdc-base','base','base'
    FROM withdrawals w JOIN receipts r ON r.id=w.receipt WHERE r.user_id=?1`;
   const rows=await all(`WITH history AS (${history}) SELECT * FROM history WHERE ${rowFilter}
    ORDER BY created DESC,id DESC,source LIMIT ?5 OFFSET ?6`,...args);
   return {account,...page(rows,offset)};
  }
 };
}
