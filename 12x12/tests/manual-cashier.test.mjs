import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Wallet} from 'ethers';
import {localDB} from '../gateway/local-db.mjs';
import {manualCashier} from '../gateway/manual-cashier.mjs';
import {authenticate} from '../gateway/auth.mjs';

const admin='admin',investor='investor',other='other';
const address=Wallet.createRandom().address;
const destination=Wallet.createRandom().address;
const hash=byte=>'0x'+byte.repeat(64);
function setup({controlDbTime=false}={}){
 let now=1_795_500_000;
 const sqlite=controlDbTime?new DatabaseSync(':memory:'):null;
 if(sqlite){
  sqlite.function('unixepoch',()=>BigInt(now));
  for(const file of readdirSync('drizzle').filter(name=>name.endsWith('.sql')).sort()){
   sqlite.exec(readFileSync('drizzle/'+file,'utf8'));
  }
 }
 const DB=sqlite?{prepare(sql){
  const statement=sqlite.prepare(sql);
  return {bind(...args){return {first:()=>statement.get(...args),all:()=>({results:statement.all(...args)}),
   run:()=>({meta:{changes:statement.run(...args).changes}})};}};
 }}:localDB(':memory:');
 const env={DB,APEX_CASHIER_ADMIN_IDS:admin};
 let interrupted;
 env.DB={prepare(statement){
  const st=DB.prepare(statement);
  return {bind(...args){
   const bound=st.bind(...args);
   return {...bound,run(){
    const result=bound.run();
    if(interrupted&&statement.includes(interrupted)){interrupted=undefined;throw Error('Injected lost write response');}
    return result;
   }};
  }};
 }};
 const options={price:async()=>({rate:'1.00',source:'Coinbase'}),clock:()=>now};
 const raw=(sql,...args)=>DB.prepare(sql).bind(...args);
 const call=async(route,body,user=investor,origin='https://apex.example')=>{
  const response=await manualCashier(new Request('https://apex.example/api/manual/'+route,{
   method:body?'POST':'GET',headers:{origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined
  }),env,user,options);
  return {code:response.status,...await response.json()};
 };
 const settings={asset:'usdc-ethereum',enabled:true,address,min_deposit:1200,max_deposit:250000,
  min_withdraw:1,max_withdraw:250000,withdrawal_fee:25,confirmations:3};
 const configure=()=>call('admin/options',settings,admin);
 const quote=(kind='deposit',amount='100',user=investor)=>call('quote',{asset:settings.asset,kind,amount,address:destination},user);
 const fundBasis=()=>{
  raw(`INSERT INTO receipts(id,user_id,payout,amount,referrer,receiver,factory,vault,created,stage)
   VALUES('basis',?, ?,100000000,'ref','rx','factory','vault',?,'active')`,investor,destination,now).run();
 };
 const attest=(quote,kwargs={})=>({success:true,ownershipVerified:true,network:quote.network,address:quote.address,crypto:quote.crypto,
  token:quote.option.token,confirmations:4,paidAt:now,index:3,note:'Verified transfer in explorer',...kwargs});
 const approve=quote=>call('admin/review',{id:quote.id,action:'approve'},admin);
 const deposit=async(amount='100',tx=hash('1'),user=investor)=>{
  const q=await quote('deposit',amount,user);assert.equal(q.code,200);
  const r=await call('submit',{id:q.id,tx},user);assert.equal(r.code,200);
  return q;
 };
 const review=(id,action,fields={})=>call('admin/review',{id,action,note:'Recorded cashier review',...fields},admin);
 const events=()=>raw('SELECT event, COUNT(*) AS n FROM manual_ledger GROUP BY event ORDER BY event').all().results;
 return {call,configure,quote,deposit,approve,fundBasis,review,events,raw,attest,
  loseResponse:(statement='INSERT INTO manual_payments')=>{interrupted=statement;},tick:seconds=>now+=seconds};
}

test('one-click approval uses the saved deposit and credits exactly once',async()=>{
 const t=setup();
 assert.equal((await t.quote()).code,409);
 assert.equal((await t.call('admin/options',null,null)).code,401);
 assert.equal((await t.call('admin/options')).code,403);
 assert.equal((await t.configure()).code,200);
 assert.equal((await t.call('options')).options.some(x=>Object.hasOwn(x,'address')),false);
 assert.equal((await t.quote('deposit','11.99')).code,400);
 const one=await t.deposit();
 const action={id:one.id,action:'approve'};
 assert.equal(one.minimum_confirmations,3);
 assert.equal((await t.call('wallet')).balance,0);
 assert.equal((await t.call('history?kind=deposit',null,other)).rows.length,0);
 assert.equal((await t.call('admin/review',action,other)).code,403);
 assert.equal((await t.call('admin/review',action,admin,'https://outside.example')).code,403);
 assert.equal((await t.call('admin/review',{...action,id:'invalid'},admin)).code,400);
 assert.throws(()=>t.raw("UPDATE manual_payments SET status='approved',transfer_index=3,confirmations=4,credit=amount WHERE id=?",one.id).run(),/manual approval evidence required/);

 const [first,retry]=await Promise.all([
  t.call('admin/review',{...action,amount:999999,tx:hash('f'),confirmations:999,index:99},admin),t.approve(one)
 ]);
 assert.deepEqual(retry,first);
 assert.equal(first.code,200);
 assert.equal(first.status,'approved');
 assert.equal(first.confirmations,null);
 assert.equal(first.transfer_index,null);
 assert.equal(t.raw('SELECT tx FROM manual_payments WHERE id=?',one.id).first().tx,hash('1'));
 assert.equal((await t.call('wallet')).balance,10000);

 const replay=await t.deposit('100',hash('1'),other);
 assert.match((await t.approve(replay)).error,/hash has already been used/i);
 assert.equal((await t.call('wallet',null,other)).balance,0);
 assert.deepEqual(t.events().map(row=>[row.event,row.n]),[['credit',1]]);
 assert.equal(t.raw('SELECT COUNT(*) AS total FROM confirmed_cashier_activity').first().total,0);
 const audit=await t.call('admin/audit?id='+one.id,null,admin);
 assert.equal(audit.rows.length,2);
 assert.equal(audit.rows[1].actor,admin);
 const payment=(await t.call('profile/history')).rows.find(row=>row.id===one.id);
 assert.deepEqual(payment.timeline,audit.rows.map(({event,created})=>({event,created})));
 assert.ok(payment.timeline.every(step=>!('actor' in step)&&!('detail' in step)));
 assert.ok(!(await t.call('profile/history',null,other)).rows.some(row=>row.id===one.id));
 assert.deepEqual(JSON.parse(audit.rows[1].detail).evidence,{
  verification:'cashier',decision:'received'
 });
 assert.equal((await t.call('admin/audit?id='+one.id)).code,403);
 assert.throws(()=>t.raw('UPDATE manual_ledger SET delta=0').run(),/immutable ledger/);
 assert.throws(()=>t.raw('DELETE FROM manual_audit').run(),/immutable audit/);
});

test('partial deposit approvals credit the adjusted amount once and share the reason with its owner',async()=>{
 const t=setup();await t.configure();
 const quote=await t.deposit('500');
 const reason='Received 495 USDC.';
 const body={id:quote.id,action:'approvePartialDeposit',credit:'495',reason};
 const decide=(change={},user=admin)=>t.call('admin/review',{...body,...change},user);
 assert.equal((await decide({},investor)).code,403);
 for(const invalid of [{credit:'0'},{credit:'500'},{credit:'501'},{credit:'495.001'},{reason:'   '}]){
  assert.equal((await decide(invalid)).code,400);
 }
 assert.throws(()=>t.raw(`UPDATE manual_payments SET status='approved',credit=49500,note=?,
  evidence='{"verification":"cashier","decision":"received"}' WHERE id=?`,reason,quote.id).run(),/manual credit mismatch/);
 assert.equal((await t.call('wallet')).balance,0);
 t.loseResponse('UPDATE manual_payments SET status=');
 assert.equal((await decide()).code,503);
 const saved=await decide();
 assert.equal(saved.code,200);
 assert.equal(saved.credit,49500);
 assert.equal(saved.note,reason);
 assert.deepEqual(await decide(),saved);
 assert.equal((await decide({credit:'494'})).code,409);
 assert.equal((await decide({reason:'Different reason'})).code,409);
 assert.equal((await t.approve(quote)).code,409);
 assert.equal((await t.review(quote.id,'rejectDeposit')).code,409);
 assert.equal((await t.call('wallet')).balance,49500);
 assert.deepEqual(t.events().map(row=>[row.event,row.n]),[['credit',1]]);
 const {rows:[deposit]}=await t.call('history?kind=deposit');
 const {rows:[history]}=await t.call('profile/history');
 for(const row of [deposit,history]){
  assert.equal(row.amount,50000);
  assert.equal(row.credit,49500);
  assert.equal(row.note,reason);
 }
 assert.deepEqual((await t.call('profile/history',null,other)).rows,[]);
 const activity=await t.call('admin/activity/user?id='+investor+'&view=deposits',null,admin);
 assert.equal(activity.totals.approved_amount,49500);
 assert.deepEqual([activity.rows[0].amount,activity.rows[0].credit,activity.rows[0].adjustment_reason],[50000,49500,reason]);
 const duplicate=await t.deposit('500',hash('1'),other);
 assert.match((await decide({id:duplicate.id})).error,/hash has already been used/i);
 assert.equal((await t.call('wallet',null,other)).balance,0);
 const competing=await t.deposit('500',hash('2'));
 const results=await Promise.all([t.approve(competing),decide({id:competing.id})]);
 assert.deepEqual(results.map(row=>row.code).sort(),[200,409]);
 assert.equal((await t.call('wallet')).balance,49500+results.find(row=>row.code===200).credit);
});

test('receiving addresses import atomically with admin permissions and preserve configured limits',async()=>{
 const t=setup();await t.configure();
 const xrp='rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
 const addresses={'usdc-ethereum':destination,'bnb-bsc':address,xrp};
 const importAddresses=(values,user=admin,origin)=>t.call('admin/receiving-addresses',{addresses:values},user,origin);
 assert.equal((await importAddresses(addresses,investor)).code,403);
 assert.equal((await importAddresses(addresses,admin,'https://other.example')).code,403);
 assert.equal((await importAddresses({...addresses,xrp:xrp.slice(0,-1)+'r'})).code,400);
 assert.equal(t.raw('SELECT COUNT(*) AS n FROM manual_options').first().n,1);
 assert.equal(t.raw('SELECT address FROM manual_options WHERE id=?','usdc-ethereum').first().address,address);
 const original=await t.quote();
 assert.equal(original.code,200);
 assert.deepEqual(await importAddresses(addresses),{code:200,active:3,updated:3});
 assert.deepEqual(await importAddresses(addresses),{code:200,active:3,updated:0});
 assert.equal(t.raw('SELECT address FROM manual_quotes WHERE id=?',original.id).first().address,address);
 const settings=(await t.call('admin/options',null,admin)).options;
 assert.equal(settings.find(x=>x.key==='usdc-ethereum').withdrawal_fee,25);
 assert.equal(settings.find(x=>x.key==='usdc-ethereum').address,destination);
 assert.equal(settings.find(x=>x.key==='bnb-bsc').network,'bsc');
 assert.equal(settings.find(x=>x.key==='xrp').withdrawal_enabled,false);
 const xrpQuote=await t.call('quote',{asset:'xrp',kind:'deposit',amount:'12'});
 assert.equal(xrpQuote.address,xrp);
 assert.equal((await t.call('quote',{asset:'xrp',kind:'withdrawal',amount:'12',address:xrp})).code,409);
 const bnbQuote=await t.call('quote',{asset:'bnb-bsc',kind:'deposit',amount:'12'});
 assert.equal(bnbQuote.address,address);
 for(const [q,tx] of [[xrpQuote,'ab'.repeat(32)],[bnbQuote,hash('b')]]){
  assert.equal((await t.call('submit',{id:q.id,tx})).code,200);
  assert.equal((await t.approve(q)).status,'approved');
 }
 assert.equal((await t.call('wallet')).balance,2400);
});

test('deposit approval credits once after an interrupted response',async()=>{
 const t=setup();await t.configure();
 const q=await t.deposit();
 const shortcut={id:q.id,action:'approveManualDeposit'};
 assert.equal((await t.call('admin/review',shortcut,other)).code,403);
 assert.equal((await t.call('admin/review',shortcut,admin)).code,400);
 assert.throws(()=>t.raw(`UPDATE manual_payments SET status='approved',credit=amount,tx=?,
  evidence='{"verification":"cashier","decision":"received"}' WHERE id=?`,hash('f'),q.id).run(),/manual approval evidence required/);
 assert.equal((await t.call('wallet')).balance,0);
 t.loseResponse('UPDATE manual_payments SET status=');
 assert.equal((await t.approve(q)).code,503);
 const approved=await t.approve(q);
 assert.equal(approved.status,'approved');
 assert.equal(approved.confirmations,null);
 assert.equal(approved.transfer_index,null);
 assert.deepEqual(await t.approve(q),approved);
 assert.equal((await t.review(q.id,'rejectDeposit')).code,409);
 assert.equal((await t.call('wallet')).balance,10000);
 const audit=(await t.call('admin/audit?id='+q.id,null,admin)).rows;
 assert.equal(JSON.parse(audit.at(-1).detail).evidence.verification,'cashier');
 const pending=await t.deposit('100',hash('5'));
 const results=await Promise.all([t.approve(pending),t.review(pending.id,'rejectDeposit')]);
 assert.deepEqual(results.map(result=>result.code).sort(),[200,409]);
});

test('cashier records an external payout using only its ID and cannot approve or refund it twice',async()=>{
 const t=setup();await t.configure();t.fundBasis();
 await t.approve(await t.deposit());
 const q=await t.quote('withdrawal','5');
 await t.call('submit',{id:q.id});
 const request={id:q.id,action:'completeManualWithdrawal',tx:hash('2')};
 const complete=()=>t.call('admin/review',request,admin);
 assert.equal((await complete()).code,409);
 assert.equal((await t.review(q.id,'approveWithdrawal')).status,'broadcasting');
 assert.equal((await t.review(q.id,'completeManualWithdrawal')).code,400);
 assert.equal((await t.review(q.id,'completeManualWithdrawal',{tx:hash('1')})).code,409);
 assert.throws(()=>t.raw("UPDATE manual_payments SET status='completed',tx=?,transfer_index=1,confirmations=8 WHERE id=?",hash('2'),q.id).run(),
  /manual invalid transition/);
 assert.equal((await t.call('cancel',{id:q.id})).code,409);
 assert.equal((await t.review(q.id,'rejectWithdrawal')).code,409);
 t.loseResponse('UPDATE manual_payments SET status=');
 assert.equal((await complete()).code,503);
 assert.equal((await complete()).status,'completed');
 assert.equal((await t.review(q.id,'completeManualWithdrawal',{tx:hash('3')})).code,409);
 const audit=(await t.call('admin/audit?id='+q.id,null,admin)).rows;
 assert.deepEqual(audit.map(row=>row.event),['submitted','broadcasting','completed']);
 assert.deepEqual(JSON.parse(audit.at(-1).detail).evidence,{verification:'cashier',decision:'sent'});
 assert.equal((await t.call('wallet')).balance,9475);
 const second=await t.quote('withdrawal','5');
 await t.call('submit',{id:second.id});
 await t.review(second.id,'approveWithdrawal');
 assert.equal((await t.review(second.id,'completeManualWithdrawal',{tx:hash('2')})).code,409);
 await t.review(second.id,'sent',{tx:hash('3'),index:5});
 assert.equal((await t.review(second.id,'completeManualWithdrawal')).status,'completed');
 assert.equal((await t.review(second.id,'rejectWithdrawal')).code,409);
 assert.deepEqual(t.events().map(row=>[row.event,row.n]),[['credit',1],['payout',2],['reserve',2]]);
});

test('one-click approval rejects hashes already used by indexed and cashier decisions',async()=>{
 const t=setup();await t.configure();t.fundBasis();
 const first=await t.deposit();
 t.raw(`UPDATE manual_payments SET status='approved',credit=amount,confirmations=?,transfer_index=?,evidence=? WHERE id=?`,
  4,3,JSON.stringify({verification:'manual',...t.attest(first)}),first.id).run();
 const replay=await t.deposit('200',hash('1'),other);
 assert.equal((await t.approve(replay)).code,409);
 assert.equal(t.raw('SELECT COUNT(*) AS total FROM confirmed_cashier_activity WHERE id=?',first.id).first().total,1);
 assert.equal((await t.call('wallet',null,other)).balance,0);

 const manual=await t.deposit('100',hash('3'));
 const duplicate=await t.deposit('100',hash('3'),other);
 const results=await Promise.all([t.approve(manual),t.approve(duplicate)]);
 assert.deepEqual(results.map(result=>result.code).sort(),[200,409]);
 const payout=await t.quote('withdrawal','5');
 await t.call('submit',{id:payout.id});
 await t.review(payout.id,'approveWithdrawal');
 assert.equal((await t.review(payout.id,'sent',{tx:hash('3'),index:3})).code,409);
 assert.equal((await t.review(payout.id,'sent',{tx:hash('4'),index:4})).status,'sent');
});

test('withdrawals enforce balance and investment cap, are retryable, and never refund after broadcast begins',async()=>{
 const t=setup();
 await t.configure();
 t.fundBasis();
 const unfunded=await t.quote('withdrawal','10');
 assert.equal((await t.call('submit',{id:unfunded.id})).code,409);
 await t.approve(await t.deposit());
 const overCap=await t.quote('withdrawal','12');
 assert.equal((await t.call('submit',{id:overCap.id})).code,409);
 const first=await t.quote('withdrawal','11.75');
 const [a,b]=await Promise.all([t.call('submit',{id:first.id}),t.call('submit',{id:first.id})]);
 assert.equal(a.code,200);assert.equal(b.code,200);
 assert.equal((await t.call('wallet')).balance,8800);
 assert.equal((await t.call('wallet')).daily_remaining,0);
 const rejected=await Promise.all([t.review(first.id,'rejectWithdrawal'),t.review(first.id,'rejectWithdrawal')]);
 assert.deepEqual(rejected.map(row=>row.code),[200,200]);
 assert.equal((await t.call('wallet')).balance,10000);
 const second=await t.quote('withdrawal','10');
 await t.call('submit',{id:second.id});
 assert.equal((await t.review(second.id,'process')).code,200);
 const lock=await t.review(second.id,'broadcast');
 assert.equal(lock.status,'broadcasting');
 assert.equal((await t.review(second.id,'rejectWithdrawal')).code,409);
 assert.equal((await t.call('cancel',{id:second.id})).code,409);
 assert.equal((await t.review(second.id,'complete',t.attest(second))).code,409);
 const sent={tx:hash('2'),index:5};
 assert.equal((await t.review(second.id,'sent',sent)).status,'sent');
 assert.equal((await t.review(second.id,'sent',sent)).status,'sent');
 assert.equal((await t.review(second.id,'sent',{...sent,tx:hash('3')})).code,409);
 assert.equal((await t.review(second.id,'complete',{verified:true,confirmations:4,paidAt:second.created})).code,400);
 assert.equal((await t.review(second.id,'rejectWithdrawal')).code,409);
 assert.equal((await t.review(second.id,'complete',t.attest(second,{confirmations:2}))).code,400);
 assert.equal((await t.review(second.id,'complete',t.attest(second))).status,'completed');
 assert.equal((await t.review(second.id,'complete',t.attest(second))).status,'completed');
 assert.equal((await t.call('wallet')).balance,8975);
 assert.deepEqual(t.events().map(row=>[row.event,row.n]),[['credit',1],['payout',1],['refund',1],['reserve',2]]);
});

test('approval races and simultaneous reservations write only the winning ledger transition',async()=>{
 const t=setup();await t.configure();t.fundBasis();
 const one=await t.deposit();
 const results=await Promise.all([t.approve(one),t.review(one.id,'rejectDeposit')]);
 assert.deepEqual(results.map(x=>x.code).sort(),[200,409]);
 const balance=(await t.call('wallet')).balance;
 assert.ok([0,10000].includes(balance));
 if(!balance)await t.approve(await t.deposit('100',hash('4')));
 const w1=await t.quote('withdrawal','9');
 const w2=await t.quote('withdrawal','9');
 const results2=await Promise.all([t.call('submit',{id:w1.id}),t.call('submit',{id:w2.id})]);
 assert.deepEqual(results2.map(x=>x.code).sort(),[200,409]);
 const winner=results2.find(x=>x.code===200);
 assert.equal((await t.call('cancel',{id:winner.id})).code,200);
 assert.equal((await t.call('cancel',{id:winner.id})).code,200);
 assert.equal((await t.call('wallet')).balance,10000);
});

test('cashier can approve a submitted deposit after quote expiry',async()=>{
 const t=setup();await t.configure();t.fundBasis();
 const old=await t.deposit();
 const expired=await t.quote('withdrawal','1');
 t.tick(601);
 assert.equal((await t.approve(old)).code,200);
 assert.equal((await t.approve(expired)).code,404);
 assert.equal((await t.call('submit',{id:expired.id})).code,409);
 assert.equal((await t.call('submit',{id:expired.id},other)).code,404);
 assert.equal((await t.call('submit',{id:expired.id},investor,'https://outside.example')).code,403);
});

test('losing a commit response does not reserve funds twice on retry',async()=>{
 const t=setup();await t.configure();t.fundBasis();
 await t.approve(await t.deposit());
 const quote=await t.quote('withdrawal','5');
 t.loseResponse();
 assert.equal((await t.call('submit',{id:quote.id})).code,503);
 assert.equal((await t.call('submit',{id:quote.id})).code,200);
 assert.equal((await t.call('wallet')).balance,9475);
 assert.equal(t.events().find(row=>row.event==='reserve').n,1);
});

test('cashier admins can find accounts, inspect balances, and audit an atomic hold and resume',async()=>{
 const t=setup();await t.configure();t.fundBasis();
 t.raw("INSERT INTO login_accounts(username,id,salt,verifier) VALUES('newaccount','new-id','salt','verifier')").run();
 const deposit=await t.deposit();
 const checked=await t.approve(deposit);
 assert.equal(checked.status,'approved');
 const quote=await t.quote('withdrawal','5');
 const queued=await t.quote('withdrawal','5');
 await t.call('submit',{id:queued.id});
 const users=await t.call('admin/users',null,admin);
 assert.deepEqual(users.rows.map(row=>row.id).sort(),['investor','new-id']);
 assert.equal((await t.call('admin/users?q=NEWACCOUNT',null,admin)).rows[0].id,'new-id');
 assert.equal((await t.call('admin/user?id=investor')).code,403);
 assert.equal((await t.call('admin/user-control',{id:investor,held:true,note:'Manual review needed'})).code,403);
 const profile=await t.call('admin/user?id=investor',null,admin);
 assert.equal(profile.account.balance,9475);
 assert.equal(profile.account.reserved,525);
 assert.equal(profile.receipts.length,1);
 assert.equal(profile.ledger.length,2);
 const control=held=>t.call('admin/user-control',{id:investor,held,note:'Manual review state'},admin);
 assert.equal((await control(true)).code,200);
 assert.equal((await control(true)).code,200);
 assert.equal((await t.call('wallet')).held,true);
 assert.equal((await t.quote()).code,409);
 assert.equal((await t.call('submit',{id:quote.id})).code,409);
 assert.equal((await t.review(queued.id,'process')).code,409);
 assert.equal((await t.call('wallet')).balance,9475);
 assert.equal((await control(false)).code,200);
 assert.equal((await t.review(queued.id,'process')).code,200);
 assert.equal((await t.call('admin/audit?id=user%3Ainvestor',null,admin)).rows.length,2);
});

test('Approve and Reject race for the same pending payout and only one can win',async()=>{
 const t=setup();await t.configure();t.fundBasis();
 await t.approve(await t.deposit());
 const quote=await t.quote('withdrawal','5');
 assert.equal((await t.call('submit',{id:quote.id})).code,200);
 const [approve,reject]=await Promise.all([t.review(quote.id,'approveWithdrawal'),t.review(quote.id,'rejectWithdrawal')]);
 assert.deepEqual([approve.code,reject.code].sort(),[200,409]);
 if(approve.code===200){
  assert.equal(approve.status,'broadcasting');
  assert.equal((await t.review(quote.id,'approveWithdrawal')).alreadyLocked,true);
  assert.equal((await t.review(quote.id,'rejectWithdrawal')).code,409);
  assert.equal((await t.call('wallet')).balance,9475);
 }else{
  assert.equal(reject.status,'rejected');
  assert.equal((await t.call('wallet')).balance,10000);
 }
});

test('wallet investing uses approved balance without requiring operator prefunding and is idempotent',async()=>{
 const t=setup();
 const now=Math.floor(Date.now()/1000);
 t.tick(now-1_795_500_000);
 await t.configure();
 const userDeposit=await t.deposit('100',hash('a'));
 const adminDeposit=await t.deposit('300',hash('b'),admin);
 const order={plan:1,amount:'100',id:crypto.randomUUID()};
 const overBalance={...order,id:crypto.randomUUID(),amount:'100.01'};
 const reserve={id:crypto.randomUUID(),amount:'200'};
 assert.equal((await t.call('invest',order)).code,409);
 assert.equal((await t.call('admin/reward-reserve',reserve)).code,403);
 assert.equal((await t.call('admin/reward-reserve')).code,403);
 assert.deepEqual((await t.call('invest')).availablePlans,[]);
 assert.deepEqual((await t.call('invest')).eligibility,{1:'balance',2:'referrals',3:'referrals'});
 assert.deepEqual(await t.call('admin/reward-reserve',null,admin),{code:200,available:0,wallet:0,minimum:1728});
 assert.equal((await t.call('admin/reward-reserve',reserve,admin)).code,409);
 await t.approve(userDeposit);
 assert.equal((await t.call('invest')).eligibility[1],'available');
 assert.deepEqual((await t.call('invest')).availablePlans,[1]);
 assert.equal((await t.call('invest',overBalance)).code,409);
 assert.equal((await t.call('invest',{...order,id:crypto.randomUUID(),plan:2})).code,409);
 assert.equal((await t.call('invest')).startDay,Math.floor(now/86400));
 assert.equal((await t.call('invest')).admin,false);
 assert.equal((await t.call('invest',null,admin)).admin,true);
 const results=await Promise.all([t.call('invest',order),t.call('invest',order),t.call('invest',{...order,id:crypto.randomUUID()})]);
 assert.deepEqual(results.map(result=>result.code),[200,200,409]);
 assert.equal((await t.call('wallet')).balance,0);
 assert.equal((await t.call('wallet')).daily_remaining,1200);
 assert.equal((await t.call('admin/reward-reserve',null,admin)).available,-14400);
 await t.approve(adminDeposit);
 const funding=await Promise.all([t.call('admin/reward-reserve',reserve,admin),t.call('admin/reward-reserve',reserve,admin)]);
 assert.deepEqual(funding.map(result=>result.available),[5600,5600]);
 assert.equal((await t.call('wallet',null,admin)).balance,10000);
 assert.equal((await t.call('invest',{...order,amount:'99'})).code,409);
 assert.equal((await t.call('invest',order,other)).code,409);
 assert.deepEqual((await t.call('profile/history')).rows.map(row=>row.kind).sort(),['deposit','investment']);
 assert.throws(()=>t.raw('DELETE FROM wallet_plans').run(),/immutable investment/);
});

test('wallet plans skip weekends and observed holidays without reducing total credits',async()=>{
 const t=setup({controlDbTime:true});
 const opened=Date.parse('2026-12-23T12:00:00Z')/1000;
 const tomorrow=opened+86400;
 const monday=Date.parse('2026-12-28T12:00:00Z')/1000;
 const midnight=(Math.floor(opened/86400)+1)*86400;
 t.tick(opened-1_795_500_000);
 await t.configure();
 await t.approve(await t.deposit('262'));
 const legacyInvestor='legacy-investor';
 await t.approve(await t.deposit('12',hash('2'),legacyInvestor));
 t.raw(`INSERT INTO wallet_plans(id,user_id,plan_id,amount,rate,days,daily,separate,created,start_day,sponsor,first_reward,daily_reward,reserve)
  VALUES ('legacy-order',?,1,1200,12,12,144,1,?,?,NULL,0,0,1728)`,legacyInvestor,opened,Math.floor(opened/86400)).run();
 assert.deepEqual((await t.call('profile',null,legacyInvestor)).nextCredit,{at:midnight,amount:144,now:opened});
 const addLegacyReferral=(id,owner,referrer)=>t.raw(`INSERT INTO receipts
  (id,user_id,payout,amount,referrer,receiver,factory,vault,created,stage)
  VALUES(?,?,?,12000000,?,?,'factory','vault',?,'active')`,id,owner,destination,referrer,id,opened-2).run();
 addLegacyReferral('sponsor-address',investor,'unattributed');
 for(let i=0;i<10;i++)addLegacyReferral('referral-'+i,'referral-'+i,'sponsor-address');
 assert.deepEqual((await t.call('invest')).availablePlans,[1,2,3]);
 for(const [plan,amount] of [[1,'12'],[2,'50'],[3,'200']]){
  const result=await t.call('invest',{plan,amount,id:crypto.randomUUID()});
  assert.equal(result.code,200);
  assert.equal(result.firstCreditAt,tomorrow);
 }
 assert.equal(t.raw('SELECT COUNT(*) AS n FROM wallet_reward_funds').first().n,0);
 const readCredits=async()=>{
  const {rows}=await t.call('profile/history');
  return rows.filter(row=>row.kind==='plan payout').map(({plan,amount,created})=>[plan,amount,created]).sort((a,b)=>a[0]-b[0]);
 };
 t.tick(midnight-opened);
 const preCredit=await t.call('profile');
 assert.equal(preCredit.balance,0);
 assert.equal((await t.call('profile',null,legacyInvestor)).balance,144);
 assert.deepEqual(preCredit.nextCredit,{at:tomorrow,amount:4894,now:midnight});
 assert.equal((await t.call('profile',null,other)).nextCredit,null);
 assert.deepEqual(await readCredits(),[]);
 t.tick(tomorrow-midnight-1);
 assert.equal((await t.call('wallet')).balance,0);
 t.tick(1);
 const expected=[[1,144,tomorrow],[2,750,tomorrow],[3,4000,tomorrow]];
 assert.deepEqual(await readCredits(),expected);
 const afterFirst=await t.call('profile');
 assert.equal(afterFirst.balance,4894);
 assert.deepEqual(afterFirst.nextCredit,{at:monday,amount:4894,now:tomorrow});
 t.tick(86400);
 assert.equal((await t.call('wallet')).balance,4894);
 t.tick(2*86400);
 assert.equal((await t.call('wallet')).balance,4894);
 assert.equal((await readCredits()).length,3);
 t.tick(86400);
 assert.equal((await t.call('wallet')).balance,9788);
 assert.equal((await readCredits()).length,6);
 t.tick(35*86400);
 assert.equal((await t.call('profile')).nextCredit,null);
 assert.equal((await t.call('wallet')).balance,26200+12*144+15*750+20*4000);
});

test('a plan opened before an observed holiday waits until the following payday',async()=>{
 const t=setup({controlDbTime:true});
 const opened=Date.parse('2027-07-02T09:15:00Z')/1000;
 const tuesday=Date.parse('2027-07-06T09:15:00Z')/1000;
 t.tick(opened-1_795_500_000);
 await t.configure();
 await t.approve(await t.deposit('12'));
 const result=await t.call('invest',{plan:1,amount:'12',id:crypto.randomUUID()});
 assert.equal(result.firstCreditAt,tuesday);
 t.tick(tuesday-opened-1);
 assert.equal((await t.call('wallet')).balance,0);
 t.tick(1);
 assert.equal((await t.call('wallet')).balance,144);
});

test('an admin can skip a payday before the first credit without reducing the plan count',async()=>{
 const t=setup({controlDbTime:true});
 const opened=Date.parse('2026-12-07T12:00:00Z')/1000;
 const wednesday=opened+2*86400;
 t.tick(opened-1_795_500_000);
 await t.configure();
 await t.approve(await t.deposit('12'));
 await t.call('invest',{plan:1,amount:'12',id:crypto.randomUUID()});
 t.tick(86400-60);
 const body={day:'2026-12-08',reason:'Unexpected public holiday'};
 assert.equal((await t.call('admin/payday-skips',body)).code,403);
 assert.equal((await t.call('admin/payday-skips',null,investor)).code,403);
 const skipped=await t.call('admin/payday-skips',body,admin);
 assert.equal(skipped.code,200);
 assert.equal(skipped.alreadyScheduled,false);
 assert.equal((await t.call('admin/payday-skips',body,admin)).alreadyScheduled,true);
 assert.equal((await t.call('admin/payday-skips',null,admin)).rows[0].actor,admin);
 assert.equal((await t.call('profile')).nextCredit.at,wednesday);
 t.tick(60);
 assert.equal((await t.call('wallet')).balance,0);
 t.tick(86400);
 assert.equal((await t.call('wallet')).balance,144);
 assert.match((await t.call('admin/payday-skips',{...body,day:'2026-12-09'},admin)).error,/already posted/);
 assert.match((await t.call('admin/payday-skips',{...body,day:'2026-12-12'},admin)).error,/already excluded/);
 assert.match((await t.call('admin/payday-skips',{...body,day:'2026-12-25'},admin)).error,/already excluded/);
 assert.match((await t.call('admin/payday-skips',{...body,day:'2026-12-07'},admin)).error,/future UTC/);
 assert.equal((await t.call('admin/payday-skips',{...body,day:'2026-02-30'},admin)).code,400);
 assert.equal(t.raw('SELECT COUNT(*) AS n FROM wallet_plan_paydays WHERE user_id=?',investor).first().n,12);
 assert.equal((await t.call('profile/history')).rows.filter(row=>row.kind==='plan payout').length,1);
});

test('the payday cutover preserves credits already earned under the prior schedule',async()=>{
 const t=setup({controlDbTime:true});
 const cutoff=Date.parse('2026-12-26T13:00:00Z')/1000;
 const opened=cutoff-2*86400;
 t.raw('UPDATE wallet_payday_policy SET starts_at=?',cutoff).run();
 t.tick(opened-1_795_500_000);
 await t.configure();
 await t.approve(await t.deposit('12'));
 await t.call('invest',{plan:1,amount:'12',id:crypto.randomUUID()});
 t.tick(2*86400);
 assert.equal((await t.call('wallet')).balance,288);
 t.tick(86400);
 const profile=await t.call('profile');
 assert.equal(profile.balance,288);
 assert.equal(profile.nextCredit.at,cutoff+2*86400);
 assert.equal((await t.call('profile/history')).rows.filter(row=>row.kind==='plan payout').length,2);
 assert.equal(t.raw("SELECT day FROM us_federal_holidays WHERE day='2027-07-05'").first().day,'2027-07-05');
 assert.equal(t.raw("SELECT day FROM us_federal_holidays WHERE day='2027-12-24'").first().day,'2027-12-24');
});

test('overlapping investments keep their own payment times',async()=>{
 const t=setup({controlDbTime:true});
 const opened=Date.parse('2026-11-30T12:00:00Z')/1000;
 t.tick(opened-1_795_500_000);
 await t.configure();
 await t.approve(await t.deposit('24'));
 const invest=()=>t.call('invest',{plan:1,amount:'12',id:crypto.randomUUID()});
 const first=await invest();
 t.tick(7200);
 const second=await invest();
 assert.equal(first.firstCreditAt,opened+86400);
 assert.equal(second.firstCreditAt,opened+86400+7200);
 t.tick(86400-7200);
 const next=await t.call('profile');
 assert.equal(next.balance,144);
 assert.deepEqual(next.nextCredit,{at:second.firstCreditAt,amount:144,now:first.firstCreditAt});
 t.tick(7200);
 const after=await t.call('profile');
 assert.equal(after.balance,288);
 assert.deepEqual(after.nextCredit,{at:first.firstCreditAt+86400,amount:144,now:second.firstCreditAt});
});

test('profile name stays private and referrals credit on each new plan interval after the first-investment commission',async()=>{
 const t=setup({controlDbTime:true});
 const today=Date.parse('2026-12-01T00:00:00Z')/1000;
 t.tick(today-1-1_795_500_000);
 await t.configure();
 assert.equal((await t.call('profile',null,null)).code,401);
 assert.equal((await t.call('profile/history',null,null)).code,401);
 assert.equal((await t.call('affiliate',null,null)).code,401);
 const empty=await t.call('affiliate',null,other);
 assert.deepEqual([empty.referralId,empty.funded,empty.totalFirst,empty.totalDaily],[null,0,0,0]);
 assert.equal((await t.call('profile',{name:'  Blue Orbit  '},investor,'https://outside.example')).code,403);
 assert.equal((await t.call('profile',{name:'a'})).code,400);
 assert.equal((await t.call('profile',{name:'  Blue Orbit  '})).name,'Blue Orbit');
 assert.equal((await t.call('profile')).name,'Blue Orbit');
 assert.notEqual((await t.call('profile',null,other)).name,'Blue Orbit');
 await t.approve(await t.deposit('500',hash('a'),admin));
 await t.approve(await t.deposit('100',hash('b'),other));
 await t.approve(await t.deposit('100',hash('c')));
 assert.equal((await t.call('admin/reward-reserve',{amount:'400',id:crypto.randomUUID()},admin)).code,200);
 assert.equal((await t.call('invest',{plan:1,amount:'12',id:crypto.randomUUID()},other)).code,200);
 const start={plan:1,amount:'25',referral:other,id:crypto.randomUUID()};
 assert.equal((await t.call('invest',start)).code,200);
 assert.equal((await t.call('invest',{...start,id:crypto.randomUUID(),referral:admin})).code,200);
 assert.equal((await t.call('profile',null,other)).referrals,1);
 const firstDay=await t.call('affiliate',null,other);
 assert.deepEqual([firstDay.referralId,firstDay.funded,firstDay.activePlans,firstDay.totalFirst,firstDay.totalDaily],[other,1,2,300,0]);
 assert.equal(firstDay.days.length,90);
 assert.deepEqual(firstDay.days.at(-1),{day:today/86400-1,first:300,daily:0});
 t.tick(1);
 const afterMidnight=await t.call('affiliate',null,other);
 assert.equal(afterMidnight.totalDaily,0);
 assert.deepEqual(afterMidnight.days.at(-1),{day:today/86400,first:0,daily:0});
 t.tick(86399);
 const firstInterval=await t.call('affiliate',null,other);
 assert.equal(firstInterval.totalDaily,50);
 assert.deepEqual(firstInterval.days.at(-1),{day:today/86400,first:0,daily:50});
 const anotherAffiliate=await t.call('affiliate?user='+other,null,'another-user');
 assert.equal(anotherAffiliate.funded,0);
 assert.equal(anotherAffiliate.totalFirst,0);
 const {rows}=await t.call('profile/history',null,other);
 assert.equal(rows.filter(row=>row.kind==='first referral reward').length,1);
 assert.equal(rows.find(row=>row.kind==='first referral reward').amount,300);
 assert.equal(rows.filter(row=>row.kind==='daily referral reward').length,2);
 assert.ok(rows.filter(row=>row.kind==='daily referral reward').every(row=>row.amount===25&&row.created===today+86399));
 assert.equal((await t.call('profile/history')).rows.filter(row=>row.kind==='plan payout').length,2);
 assert.equal((await t.call('profile/history',null,'another-user')).rows.length,0);
 t.tick(20*86400);
 const ended=await t.call('affiliate',null,other);
 assert.equal(ended.activePlans,0);
 assert.equal(ended.totalDaily,600);
 assert.equal(ended.days.reduce((total,day)=>total+day.daily,0),600);
});

test('signup attribution holds across sessions and unlocks plans at five and ten distinct funded referrals',async()=>{
 const t=setup({controlDbTime:true}), base='https://apex.example';
 const friday=Date.parse('2026-12-04T12:00:00Z')/1000, monday=friday+3*86400;
 t.tick(friday-1_795_500_000);
 await t.configure();
 await t.approve(await t.deposit('500',hash('a'),other));
 await t.approve(await t.deposit('12',hash('b'),admin));
 const plan=(tier,amount)=>({id:crypto.randomUUID(),plan:tier,amount});
 assert.equal((await t.call('invest',plan(1,'12'),other)).code,200);
 assert.equal((await t.call('invest',plan(1,'12'),admin)).code,200);
 const sponsor=(await t.call('affiliate',null,other)).referralId;
 assert.equal(sponsor,other);
 const env={DB:{prepare:statement=>({bind:(...args)=>t.raw(statement,...args)})}};
 const register=async i=>{
  const response=await authenticate(new Request(base+'/api/register',{
   method:'POST',headers:{origin:base,'content-type':'application/json'},
   body:JSON.stringify({email:'referred-'+i+'@example.test',password:'Fixture-password-123',referral:sponsor})
  }),env,null,'selfhost','local');
  assert.equal(response.status,200);
  const status=await authenticate(new Request(base+'/api/status',{
   headers:{cookie:response.headers.get('set-cookie').split(';')[0]}
  }),env,null,'selfhost','local');
  assert.equal(t.raw('SELECT referred_by FROM login_accounts WHERE id=?',status.user).first().referred_by,sponsor);
  return status.user;
 };
 let firstInvestor;
 for(let i=0;i<10;i++){
  const user=await register(i);
  if(i===0)firstInvestor=user;
  assert.equal((await t.call('affiliate',null,other)).funded,i);
  assert.equal((await t.approve(await t.deposit('50',hash(String(i)),user))).code,200);
  assert.equal((await t.call('affiliate',null,other)).funded,i);
  const request=plan(1,'25');
  // A fresh session needs no invite payload and cannot replace the signup sponsor.
  const results=await Promise.all([t.call('invest',request,user),t.call('invest',{...request,referral:admin},user)]);
  assert.ok(results.every(result=>result.code===200&&result.id===request.id));
  const access=await t.call('invest',null,other);
  assert.equal(access.fundedReferrals,i+1);
  assert.equal(access.eligibility[2],i<4?'referrals':'available');
  assert.equal(access.eligibility[3],i<9?'referrals':'available');
  if(i===3)assert.equal((await t.call('invest',plan(2,'50'),other)).code,409);
  if(i===8)assert.equal((await t.call('invest',plan(3,'200'),other)).code,409);
 }
 assert.equal((await t.call('invest',plan(1,'25'),firstInvestor)).code,200);
 const before=await t.call('affiliate',null,other);
 assert.deepEqual([before.funded,before.totalFirst,before.totalDaily],[10,3000,0]);
 assert.equal((await t.call('affiliate',null,admin)).totalFirst,0);
 assert.equal((await t.call('invest',plan(2,'50'),other)).code,200);
 assert.equal((await t.call('invest',plan(3,'200'),other)).code,200);
 t.tick(monday-friday-1);
 assert.equal((await t.call('affiliate',null,other)).totalDaily,0);
 t.tick(1);
 const after=await t.call('affiliate',null,other);
 assert.deepEqual([after.funded,after.totalFirst,after.totalDaily],[10,3000,275]);
 const history=(await t.call('profile/history',null,other)).rows;
 assert.equal(history.filter(row=>row.kind==='first referral reward').length,10);
 assert.equal(history.filter(row=>row.kind==='daily referral reward').length,11);
 assert.equal((await t.call('affiliate',null,other)).totalDaily,275);
});

test('one-click rejection records the cashier without a reason or a credit',async()=>{
 const t=setup();await t.configure();
 const deposit=await t.deposit();
 const request={id:deposit.id,action:'rejectDeposit'};
 assert.equal((await t.call('admin/review',request)).code,403);
 const rejected=await t.call('admin/review',request,admin);
 assert.equal(rejected.status,'rejected');
 assert.equal(rejected.note,null);
 assert.equal(rejected.confirmations,null);
 assert.deepEqual(await t.call('admin/review',request,admin),rejected);
 assert.equal((await t.approve(deposit)).code,409);
 assert.equal((await t.call('wallet')).balance,0);
 const audit=(await t.call('admin/audit?id='+deposit.id,null,admin)).rows;
 assert.equal(audit.length,2);
 assert.equal(audit[1].actor,admin);
 assert.equal(audit[1].event,'rejected');
});

test('admin request filters combine email, hash, status and network',async()=>{
 const t=setup();await t.configure();
 t.raw('INSERT INTO login_accounts(username,id,salt,verifier,email) VALUES(?,?,?,?,?)',
  'customer',investor,'salt','verifier','customer@example.com').run();
 const first=await t.deposit('100',hash('a'));
 const second=await t.deposit('80',hash('b'),other);
 await t.approve(first);
 const queue=(filters,user=admin)=>t.call('admin/queue?kind=deposit&'+new URLSearchParams(filters),null,user);
 const ids=result=>result.rows.map(row=>row.id);
 assert.equal((await queue({status:'all'},investor)).code,403);
 assert.deepEqual(ids(await queue({status:'approved',network:'ethereum',q:'CUSTOMER@example.com'})),[first.id]);
 assert.deepEqual(ids(await queue({status:'pending',q:hash('B')})),[second.id]);
 assert.deepEqual(ids(await queue({status:'all',q:first.id})),[first.id]);
 assert.deepEqual(ids(await queue({status:'all',network:'solana',q:first.id})),[]);
 assert.equal((await queue({status:'invalid'})).code,400);
});


test('support tickets are private, accept idempotent replies, and appear in the administrator inbox',async()=>{
 const t=setup();
 const ticket={id:crypto.randomUUID(),subject:'Deposit question',message:'Where can I find my request?'};
 assert.equal((await t.call('support/create',ticket,null)).code,401);
 assert.equal((await t.call('support/create',ticket,investor,'https://outside.example')).code,403);
 const [first,retry]=await Promise.all([t.call('support/create',ticket),t.call('support/create',ticket)]);
 assert.deepEqual(first,{code:200,id:ticket.id});
 assert.deepEqual(retry,first);
 const thread='support/thread?id='+ticket.id;
 assert.equal((await t.call(thread,null,other)).code,404);
 assert.deepEqual((await t.call('support/tickets',null,other)).tickets,[]);
 assert.equal((await t.call('admin/support/tickets',null,investor)).code,403);
 const reply={id:crypto.randomUUID(),ticketId:ticket.id,message:'Open Wallet and view your history.'};
 assert.equal((await t.call('support/reply',reply,other)).code,404);
 assert.equal((await t.call('admin/support/reply',reply,other)).code,403);

 const inbox=await t.call('admin/support/tickets',null,admin);
 assert.equal(inbox.tickets[0].user_id,investor);
 assert.equal(inbox.tickets[0].answered,0);
 t.tick(3);
 const verdict=await t.call('admin/support/reply',reply,admin);
 assert.deepEqual(verdict,{code:200,id:reply.id});
 assert.deepEqual(await t.call('admin/support/reply',reply,admin),verdict);
 const view=await t.call(thread);
 assert.equal(view.ticket.answered,1);
 assert.equal(view.messages.length,2);
 assert.deepEqual(view.messages.map(({from_support:role,body})=>[role,body]),[[0,ticket.message],[1,reply.message]]);
 assert.ok(view.messages.every(item=>!Object.hasOwn(item,'author_id')));
 assert.equal((await t.call('support/reply',{id:crypto.randomUUID(),ticketId:ticket.id,message:'Thanks, I found it.'})).code,200);
 assert.equal((await t.call(thread)).ticket.answered,0);
});

test('admin activity reports ledger totals and direct referrals without granting customer access',async()=>{
 const t=setup({controlDbTime:true});
 const monday=Date.parse('2026-12-07T12:10:00Z')/1000;
 t.tick(monday-1_795_500_000);
 assert.equal((await t.configure()).code,200);
 for(const [username,id,email,sponsor] of [
  ['sponsor',other,'sponsor@example.test',null],
  ['funded-member',investor,'funded@example.test',other],
  ['registered-member','unfunded','unfunded@example.test',other]
 ]){
  t.raw('INSERT INTO login_accounts(username,id,salt,verifier,email,referred_by) VALUES(?,?,?,?,?,?)',
   username,id,'salt','verifier',email,sponsor).run();
 }
 const approved=await t.deposit('100',hash('1'));
 assert.equal((await t.approve(approved)).code,200);
 assert.equal((await t.approve(approved)).code,200);
 const pending=await t.deposit('60',hash('2'));
 const rejected=await t.deposit('50',hash('3'));
 assert.equal((await t.review(rejected.id,'rejectDeposit')).code,200);
 const request={id:crypto.randomUUID(),plan:1,amount:'25'};
 assert.equal((await t.call('invest',request)).code,200);
 assert.equal((await t.call('invest',request)).code,200);
 const withdrawal=await t.quote('withdrawal','2');
 assert.equal(withdrawal.code,200);
 assert.equal((await t.call('submit',{id:withdrawal.id})).code,200);

 const list=(q,user=admin)=>t.call('admin/activity/users?'+new URLSearchParams({q}),null,user);
 const view=(id,tab='overview',filters={},user=admin)=>t.call('admin/activity/user?'+new URLSearchParams({id,view:tab,...filters}),null,user);
 for(const tab of ['overview','affiliates','deposits','investments','withdrawals']){
  assert.equal((await view(investor,tab,{},investor)).code,403);
  assert.equal((await view(investor,tab,{},null)).code,401);
 }
 assert.equal((await list('sponsor',investor)).code,403);
 assert.equal((await view('unknown')).code,404);
 assert.deepEqual((await list('FUNDED@example.test')).rows.map(row=>row.id),[investor,'unfunded']);
 assert.deepEqual((await list('funded-member')).rows.map(row=>row.id),[investor]);
 assert.deepEqual((await list(other)).rows.map(row=>row.id),[other]);
 assert.deepEqual((await list('%')).rows,[]);

 const overview=await view(investor);
 assert.equal(overview.account.created_at,monday);
 assert.equal(overview.account.referrer_id,other);
 assert.equal(overview.referrer.email,'sponsor@example.test');
 assert.equal(overview.totals.approved_deposits,10000);
 assert.equal(overview.totals.completed_withdrawals,0);
 assert.equal(overview.totals.balance,7275);
 assert.ok(!Object.hasOwn(overview.account,'verifier'));

 const deposits=await view(investor,'deposits');
 assert.deepEqual(deposits.totals,{approved_amount:10000,approved_count:1,pending_count:1,rejected_count:1});
 assert.deepEqual((await view(investor,'deposits',{status:'pending'})).rows.map(row=>row.id),[pending.id]);
 assert.deepEqual((await view(investor,'deposits',{status:'rejected'})).rows.map(row=>row.id),[rejected.id]);
 assert.equal(deposits.rows.find(row=>row.id===approved.id).approved_at,monday);
 assert.equal(deposits.rows.find(row=>row.id===pending.id).approved_at,null);
 assert.equal((await view(investor,'deposits',{from:'2026-12-08'})).totals.approved_amount,0);
 assert.equal((await view(investor,'deposits',{from:'2026-02-30'})).code,400);
 assert.equal((await view(investor,'deposits',{status:'sent'})).code,400);
 assert.equal((await view(investor,'deposits',{offset:20})).rows.length,0);
 assert.equal((await view(investor,'withdrawals')).rows[0].status,'pending');
 await t.review(withdrawal.id,'approveWithdrawal');
 await t.review(withdrawal.id,'completeManualWithdrawal',{tx:hash('f')});
 assert.equal((await view(investor)).totals.completed_withdrawals,200);
 assert.equal((await view(investor,'withdrawals',{status:'completed'})).rows[0].id,withdrawal.id);

 const [{rows:[plan]},affiliates]=await Promise.all([view(investor,'investments'),view(other,'affiliates')]);
 assert.equal(plan.status,'active');
 assert.equal(plan.credits,0);
 assert.equal(plan.next_credit_at,monday+86400);
 const funded=affiliates.rows.find(row=>row.id===investor);
 assert.deepEqual([funded.status,funded.approved_deposits,funded.first_investment,funded.commissions],
  ['funded',10000,2500,300]);
 assert.deepEqual((await view(other,'affiliates',{status:'unfunded'})).rows.map(row=>row.id),['unfunded']);
 assert.deepEqual(affiliates.referrals,{total:2,funded:1});
 assert.deepEqual((await view(other)).referrals,affiliates.referrals);
 const customer=await t.call('affiliate',null,other);
 assert.equal(customer.totalReferrals,2);
 assert.equal(customer.funded,1);
 assert.deepEqual(customer.directReferrals.rows,[
  {username:'registered-member',funded:false},{username:'funded-member',funded:true}
 ]);
 assert.equal(customer.directReferrals.next,null);
 assert.deepEqual((await t.call('affiliate/referrals?user='+other)).rows,[]);

 t.tick(86400);
 assert.equal((await view(other)).totals.referral_commissions,325);
 assert.equal((await view(other,'affiliates',{status:'funded'})).rows[0].commissions,325);
 assert.equal((await view(investor,'investments')).rows[0].credits,300);
 t.tick(20*86400);
 const [completed]= (await view(investor,'investments',{status:'completed'})).rows;
 assert.equal(completed.credits,3600);
 assert.equal(completed.next_credit_at,null);
});


test('the referral dashboard paginates its own referrals and filters private account identifiers',async()=>{
 const t=setup({controlDbTime:true});
 for(let i=0;i<22;i++){
  const id='signup-'+String(i).padStart(2,'0');
  t.raw('INSERT INTO login_accounts(username,id,salt,verifier,email,referred_by) VALUES(?,?,?,?,?,?)',
   i===21?id:'member-'+i,id,'salt','verifier',id+'@example.test',other).run();
 }
 t.raw("INSERT INTO wallet_profiles VALUES (?,?)",'signup-21','private@example.test').run();
 const first=await t.call('affiliate',null,other);
 assert.equal(first.totalReferrals,22);
 assert.equal(first.funded,0);
 assert.equal(first.directReferrals.rows.length,20);
 assert.deepEqual(first.directReferrals.rows[0],{username:null,funded:false});
 assert.equal(first.directReferrals.next,20);
 const next=await t.call('affiliate/referrals?offset=20',null,other);
 assert.deepEqual(next.rows,[{username:'member-1',funded:false},{username:'member-0',funded:false}]);
 assert.equal(next.next,null);
 assert.equal((await t.call('affiliate/referrals?offset=-1',null,other)).code,400);
 assert.equal((await t.call('affiliate/referrals?offset=20',null,null)).code,401);
});

test('announcements are private, admin-managed, and replaceable without clearing a newer post',async()=>{
 const t=setup();
 const manage=(body,user=admin,origin)=>t.call('admin/announcement',body,user,origin);
 assert.equal((await t.call('announcement',null,null)).code,401);
 assert.equal((await t.call('announcement')).announcement,null);
 const draft={action:'publish',message:'Schedule update.\nCheck your profile.'};
 assert.equal((await manage(draft,investor)).code,403);
 assert.equal((await manage(draft,admin,'https://outside.example')).code,403);
 assert.equal((await manage({action:'publish',message:'  '})).code,400);
 assert.equal((await manage({action:'publish',message:'x'.repeat(601)})).code,400);
 const first=(await manage(draft)).announcement;
 assert.equal(first.message,draft.message);
 assert.deepEqual((await t.call('announcement',null,other)).announcement,first);
 assert.deepEqual((await manage(null)).announcement,first);
 assert.deepEqual(Object.keys(first).sort(),['id','message','published_at']);
 assert.equal((await t.call('announcement',null,null)).code,401);
 const replacement=(await manage({action:'publish',message:'The schedule has changed.'})).announcement;
 assert.notEqual(replacement.id,first.id);
 assert.deepEqual((await t.call('announcement')).announcement,replacement);
 assert.equal((await manage({action:'clear',id:first.id})).code,409);
 assert.deepEqual((await t.call('announcement')).announcement,replacement);
 assert.equal((await manage({action:'clear',id:replacement.id},investor)).code,403);
 assert.deepEqual(await manage({action:'clear',id:replacement.id}),{code:200,announcement:null});
 assert.deepEqual(await manage({action:'clear',id:replacement.id}),{code:200,announcement:null});
 assert.equal((await t.call('announcement')).announcement,null);
});
