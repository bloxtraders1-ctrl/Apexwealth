import {tiers} from './tiers.js';
import {rememberReferral} from './referral.js';
rememberReferral();
import {$,fillIcons,renderMetrics,calc} from './ui.js';
const page=document.body.dataset.page;
for(const node of document.querySelectorAll('[data-shared-plan]')){
 const tier=tiers.find(plan=>String(plan.id)===node.closest('[data-tier-id]').dataset.tierId);
 const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
 node.textContent={rate:tier.rate+'%',days:tier.days+' paydays',range:dollars.format(tier.min)+'–'+dollars.format(tier.max),referrals:tier.referrals+' required'}[node.dataset.sharedPlan];
}
let separate=true;
let refreshCalculator;
const policy=$('plan-policy');
if ($('calc-tier')) {
 const picker=$('calc-tier'), input=$('amount'), range=$('amount-range');
 for(const tier of tiers)picker.add(new Option('Plan '+tier.id+' · '+tier.rate+'% per payday',tier.id));
 const selected=()=>tiers[Number(picker.value)-1];
 const update=()=>calc(separate,selected());
 picker.onchange=()=>{
  const {min,max,days}=selected();
  for(const field of [input,range]){field.min=min;field.max=max;}
  input.value=Math.max(min,Math.min(max,Number(input.value))).toFixed(2);
  $('range-min').textContent='$'+min.toLocaleString('en-US')+' minimum';
  $('range-max').textContent='$'+max.toLocaleString('en-US')+' maximum';
  $('term-label').textContent=days+' paydays';
  update();
 };
 input.oninput=update;
 range.oninput=()=>{input.value=Number(range.value).toFixed(2);update();};
 refreshCalculator=update;
 picker.onchange();
}
if(refreshCalculator||policy){
 fetch('/config.json',{cache:'no-store',signal:AbortSignal.timeout(5000)}).then(response=>{
  if(!response.ok)throw Error('Settings unavailable.');
  return response.json();
 }).then(config=>{
  separate=config.separatePrincipal!==false;
  refreshCalculator?.();
  if(policy)policy.textContent=(separate?'The invested principal unlocks separately at maturity. ':'Scheduled payouts include the invested principal. ')+
   (config.capOnBalance?'The daily cap uses the unlocked balance at the first withdrawal each UTC day.':'The daily cap uses recorded invested principal and resets at midnight UTC.');
 }).catch(()=>{});
}
if(page==='index'){
 const previous={portfolio:'/profile',referrals:'/referrals',deposit:'/deposit',plan:'/plan'};
 if(previous[location.hash.slice(1)])location.replace(previous[location.hash.slice(1)]+location.search);
 if($('metrics'))renderMetrics();
}
fillIcons();
void import('./support-launcher.js');
if(page==='cashier-review')await import('./review.js');
await import('./account-nav.js');
if(page==='plan')await import('./plan-access.js');
if(page==='profile')await import('./profile.js');
if(page==='referrals')await import('./affiliate.js');
