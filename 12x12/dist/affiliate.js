import {api,element,link} from './cashier-api.js';
import {cashier,cents} from './manual-ui.js';
import {tiers} from './tiers.js';
import {referralRates} from './referral.js';
import {$} from './ui.js';

const dayFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const formatDay=day=>dayFormat.format(day*86_400_000);
for(const node of document.querySelectorAll('[data-affiliate-rate]'))node.textContent=referralRates[node.dataset.affiliateRate]+'%';

function showInvite(referralId){
 if(!referralId){
  $('affiliate-link-locked').hidden=false;
  return;
 }
 const url=new URL('/plan',location.origin);
 url.searchParams.set('r',referralId);
 const input=$('affiliate-link');
 const copy=$('affiliate-copy');
 const message=$('affiliate-copy-status');
 input.value=url.href;
 input.onclick=()=>input.select();
 copy.onclick=async()=>{
  try{
   await navigator.clipboard.writeText(input.value);
   message.textContent='Referral link copied.';
  }catch{
   input.focus();
   input.select();
   message.textContent='Copy the selected link.';
  }
 };
 $('affiliate-link-group').hidden=false;
}

function showProgress(funded){
 for(const tier of tiers.filter(tier=>tier.referrals>0)){
  const progress=Math.min(funded,tier.referrals);
  const unlocked=progress===tier.referrals;
  const card=element('article',null,'affiliate-progress-card');
  const head=element('div',null,'affiliate-progress-head');
  const title=element('h3','Plan '+tier.id);
  const status=element('span',unlocked?'Unlocked':'Locked','affiliate-plan-status');
  status.dataset.unlocked=String(unlocked);
  head.append(title,status);
  const bar=element('progress');
  bar.max=tier.referrals;
  bar.value=progress;
  bar.setAttribute('aria-label','Funded referrals needed for Plan '+tier.id);
  const foot=element('div',null,'affiliate-progress-foot');
  foot.append(element('span',progress+' of '+tier.referrals+' funded referrals'),link('/plan#plan-'+tier.id,'View plan'));
  card.append(head,bar,foot);
  $('affiliate-plan-progress').append(card);
 }
}

function showChart(days,range){
 const period=days.slice(-range);
 const total=period.reduce((sum,day)=>sum+day.first+day.daily,0);
 const tick=Math.ceil(Math.max(100,...period.map(day=>day.first+day.daily))/4);
 const axis=Array.from({length:5},(_,index)=>element('span',cents((4-index)*tick)));
 $('affiliate-y-axis').replaceChildren(...axis);
 $('affiliate-range-total').textContent=cents(total);
 $('affiliate-range-label').textContent='credited in the last '+range+' days';
 const markers=[period.at(0),period[Math.floor(period.length/2)],period.at(-1)];
 $('affiliate-x-axis').replaceChildren(...markers.map(day=>element('span',formatDay(day.day))));

 const plot=$('affiliate-plot');
 plot.style.setProperty('--days',period.length);
 plot.dataset.range=String(range);
 plot.setAttribute('aria-label','Wallet commissions over the last '+range+' days: '+cents(total)+'.');
 if(!total){
  plot.replaceChildren(element('p','No commissions in this period.','affiliate-chart-empty'));
  return;
 }
 const bars=period.map(day=>{
  const bar=element('div',null,'affiliate-bar');
  bar.style.setProperty('--daily',day.daily/(4*tick)*100+'%');
  bar.style.setProperty('--first',day.first/(4*tick)*100+'%');
  bar.title=formatDay(day.day)+' · First investment '+cents(day.first)+' · Daily '+cents(day.daily);
  return bar;
 });
 plot.replaceChildren(...bars);
}

function showMetrics(data){
 const metrics=[
  ['affiliate-total',data.totalFirst+data.totalDaily,cents],
  ['affiliate-funded',data.funded,String],
  ['affiliate-active',data.activePlans,String],
  ['affiliate-daily',data.totalDaily,cents]
 ];
 for(const [id,value,format] of metrics)$(id).textContent=format(value);
 const {gsap}=window;
 if(!gsap||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const media=gsap.matchMedia();
 media.add({
  motion:'(prefers-reduced-motion: no-preference)',
  desktop:'(min-width: 768px) and (pointer: fine)'
 },({conditions})=>{
  if(!conditions.motion)return;
  const timeline=gsap.timeline({
   defaults:{duration:conditions.desktop?0.48:0.29,ease:'power2.out'},
   onComplete:()=>media.revert()
  });
  const restore=[];
  for(const [index,[id,value,format]] of metrics.entries()){
   const target=$(id), display=element('span',format(value),'affiliate-motion-value');
   display.setAttribute('aria-hidden','true');
   target.append(display);
   target.classList.add('affiliate-motion-number');
   restore.push(()=>{
    display.remove();
    target.classList.remove('affiliate-motion-number');
   });
   if(value){
    const count={current:Math.floor(value*0.6)};
    timeline.to(count,{current:value,onUpdate:()=>{display.textContent=format(Math.round(count.current));}},index*0.045);
   }
  }
  timeline.from('.affiliate-metrics .panel',{y:conditions.desktop?18:6,opacity:0.86,
   stagger:conditions.desktop?0.075:0.035,clearProps:'opacity,transform'},0);
  return ()=>restore.forEach(reset=>reset());
 });
}

function showDirectReferrals(data){
 const list=$('affiliate-referrals-list'),more=$('affiliate-referrals-more'),status=$('affiliate-referrals-status');
 $('affiliate-referral-total').textContent=data.totalReferrals;
 $('affiliate-referrals-empty').hidden=data.totalReferrals>0;
 list.hidden=data.totalReferrals===0;
 let next;
 const append=page=>{
  for(const referral of page.rows){
   const row=element('li');
   row.append(element('span',referral.username||'12x12 member'),
    element('span',referral.funded?'Funded':'Not funded','secondary'));
   list.append(row);
  }
  next=page.next;
  more.hidden=next===null;
 };
 append(data.directReferrals);
 more.onclick=async()=>{
  more.disabled=true;
  status.hidden=true;
  try{
   const page=await cashier('affiliate/referrals?offset='+next);
   append(page);
   status.textContent=page.rows.length+' more referrals shown.';
  }catch(error){status.textContent=error.message;}
  finally{status.hidden=false;more.disabled=false;}
 };
}

async function load(){
 const message=$('affiliate-message');
 const {signedIn}=await api('status');
 if(!signedIn){
  message.textContent='';
  $('affiliate-sign-in').hidden=false;
  return;
 }
 const data=await cashier('affiliate');
 showInvite(data.referralId);
 showDirectReferrals(data);
 showProgress(data.funded);
 showChart(data.days,30);
 const ranges=$('affiliate-ranges').querySelectorAll('button');
 for(const control of ranges){
  control.onclick=()=>{
   for(const other of ranges)other.setAttribute('aria-pressed',String(other===control));
   showChart(data.days,Number(control.dataset.days));
  };
 }
 message.textContent='';
 $('affiliate-history').hidden=false;
 $('affiliate-dashboard').hidden=false;
 showMetrics(data);
}

load().catch(error=>{$('affiliate-message').textContent=error.message;});
