import {element,tokenAmount} from './cashier-api.js';
import {cashier,cents,field,button,notice,makeDetails,statusLabel,when} from './manual-ui.js';
import {tiers} from './tiers.js';

const details={
 overview:'Overview',
 affiliates:'Affiliates',
 deposits:'Deposits',
 investments:'Investments and withdrawals'
};
const statusOptions={
 affiliates:['funded','unfunded'],
 deposits:['pending','approved','rejected'],
 investments:['active','completed','review','created','refunded','refund-requested','archived'],
 withdrawals:['pending','processing','broadcasting','sent','completed','rejected','cancelled','review']
};
const labels={
 funded:'Funded',unfunded:'Not funded',approved:'Approved',active:'Active',review:'In review',
 created:'Awaiting transfer',refunded:'Refunded','refund-requested':'Refund requested',archived:'Archived'
};
const statusName=value=>labels[value]||statusLabel(value);
const name=account=>account.display_name||account.email||account.username||account.id;
const timestamp=value=>value==null?'Not recorded':when(value);
const measured=value=>value==null?'—':cents(value);
const assetName=asset=>asset.toUpperCase().split('-')[0];

function status(value){
 const badge=element('span',statusName(value),'activity-status');
 badge.dataset.status=value;
 return badge;
}

function table(caption,heads,rows){
 if(!rows.length)return element('p','No records match this view.','panel activity-empty');
 const wrap=element('div',null,'panel activity-table-wrap');
 const grid=element('table',null,'activity-table');
 grid.setAttribute('role','table');
 grid.append(element('caption',caption));
 const header=grid.createTHead();header.setAttribute('role','rowgroup');
 const head=header.insertRow();head.setAttribute('role','row');
 for(const title of heads){
  const cell=element('th',title);cell.scope='col';cell.setAttribute('role','columnheader');head.append(cell);
 }
 const body=grid.createTBody();body.setAttribute('role','rowgroup');
 for(const values of rows){
  const row=body.insertRow();row.setAttribute('role','row');
  values.forEach((value,index)=>{
   const cell=row.insertCell();cell.setAttribute('role','cell');
   cell.dataset.label=heads[index];
   if(value instanceof Node)cell.append(value);
   else cell.textContent=value??'—';
  });
 }
 wrap.append(grid);return wrap;
}

function summary(values){
 const group=element('dl',null,'activity-metrics');
 for(const [label,value] of values){
  const item=element('div',null,'panel');
  item.append(element('dt',label),element('dd',value));group.append(item);
 }
 return group;
}

export function mountUserActivity(content){
 content.classList.add('user-activity');
 const heading=element('h2','User Activity');
 const search=element('form',null,'activity-controls');
 const searchInput=field(search,'Username, email, user ID, or referral code',{type:'search',maxLength:180});
 const searchButton=element('button','Search','primary');
 searchButton.type='submit';search.append(searchButton);
 const screen=element('section');
 const list=element('div');
 screen.append(search,list);content.append(heading,screen);
 let searchQuery='', searchOffset=0, version=0;

 function showLoading(target){
  const message=notice();message.textContent='Loading records…';target.replaceChildren(message);return message;
 }
 function showError(message,error){
  message.dataset.tone='error';message.textContent=error.message;
 }
 function accountButton(id,label){
  const control=button(label,()=>openUser(id));
  control.classList.add('activity-account-link');return control;
 }
 function pager(data,go){
  const controls=element('nav',null,'activity-pager');
  controls.setAttribute('aria-label','Activity pagination');
  if(data.offset)controls.append(button('Previous',()=>go(Math.max(0,data.offset-20))));
  if(data.rows.length)controls.append(element('span','Records '+(data.offset+1)+'–'+(data.offset+data.rows.length),'secondary'));
  if(data.next!==null)controls.append(button('Next',()=>go(data.next)));
  return controls;
 }

 async function showList(offset=searchOffset){
  searchOffset=offset;
  const current=++version;
  const message=showLoading(list);
  if(!screen.contains(search))screen.replaceChildren(search,list);
  try{
   const query=new URLSearchParams({q:searchQuery,offset});
   const data=await cashier('admin/activity/users?'+query);
   if(current!==version)return;
   list.replaceChildren(table('Accounts',['Account','User ID','Cashier status'],data.rows.map(user=>[
    accountButton(user.id,name(user)),user.id,user.held?'On hold':'Active'
   ])),pager(data,showList));
  }catch(error){if(current===version)showError(message,error);}
 }
 search.addEventListener('submit',event=>{
  event.preventDefault();searchQuery=searchInput.value.trim();void showList(0);
 });

 function openUser(id){
  const back=button('Back to accounts',async()=>{await showList();searchInput.focus();});
  const userHeading=element('h3','Account activity');
  userHeading.tabIndex=-1;
  const tabs=element('nav',null,'manual-tabs activity-tabs');
  tabs.setAttribute('aria-label','User detail views');
  const detail=element('section');
  screen.replaceChildren(back,userHeading,tabs,detail);
  userHeading.focus();

  function select(tab){
   for(const control of tabs.children)control.setAttribute('aria-pressed',String(control.dataset.view===tab));
   const results=element('div');
   if(tab==='overview'){
    detail.replaceChildren(results);void load('overview',results);return;
   }
   const controls=element('form',null,'activity-controls');
   let recordType;
   if(tab==='investments'){
    recordType=field(controls,'Record type',{tag:'select'});
    recordType.add(new Option('Investments','investments'));
    recordType.add(new Option('Withdrawals','withdrawals'));
   }
   const from=field(controls,'From (UTC)',{type:'date'});
   const through=field(controls,'Through (UTC)',{type:'date'});
   const filter=field(controls,'Status',{tag:'select'});
   const updateStatus=()=>{
    filter.replaceChildren(new Option('All statuses',''));
    for(const value of statusOptions[recordType?.value||tab])filter.add(new Option(statusName(value),value));
   };
   updateStatus();
   const apply=element('button','Apply filters','primary');
   apply.type='submit';controls.append(apply);
   const refresh=()=>load(recordType?.value||tab,results,{from:from.value,through:through.value,status:filter.value});
   controls.addEventListener('submit',event=>{event.preventDefault();void refresh();});
   recordType?.addEventListener('change',()=>{updateStatus();void refresh();});
   detail.replaceChildren(controls,results);void refresh();
  }
  for(const [key,label] of Object.entries(details)){
   const control=button(label,()=>select(key));control.dataset.view=key;tabs.append(control);
  }
  select('overview');

  async function load(view,target,filter={},offset=0){
   const current=++version;
   const message=showLoading(target);
   try{
    const data=await cashier('admin/activity/user?'+new URLSearchParams({id,view,offset,...filter}));
    if(current!==version)return;
    userHeading.textContent=name(data.account);
    display(view,target,data);
    if(view!=='overview')target.append(pager(data,next=>load(view,target,filter,next)));
   }catch(error){if(current===version)showError(message,error);}
  }
 }

 function display(view,target,data){
  const {account,rows,totals}=data;
  if(view==='overview'){
   target.replaceChildren(summary([
    ['Available wallet balance',cents(totals.balance)],
    ['Approved wallet deposits',cents(totals.approved_deposits)],
    ['Completed wallet withdrawals',cents(totals.completed_withdrawals)],
    ['Referral commissions credited',cents(totals.referral_commissions)]
   ]),makeDetails([
    ['User ID',account.id],['Username',account.username],['Email',account.email],
    ['Cashier status',account.held?'On hold':'Active'],['Signup date',timestamp(account.created_at)],
    ['Total direct referrals',data.referrals.total],['Funded direct referrals',data.referrals.funded],
    ['Referred by',account.referrer_id?accountButton(account.referrer_id,data.referrer?name(data.referrer):account.referrer_id):'—'],
    ['Completed Base withdrawals',tokenAmount(totals.base_withdrawals)+' USDC']
   ]));
  }
  if(view==='affiliates'){
   target.replaceChildren(makeDetails([['Referral code',account.referral_code||'Available after the first funded investment'],
    ['Total direct referrals',data.referrals.total],['Funded direct referrals',data.referrals.funded]]),
    table('Direct referrals',['Affiliate','Signup date','Funded status','Approved deposits','First funded investment','Commissions credited'],rows.map(row=>[
     accountButton(row.id,row.display_name||(row.username!==row.id&&row.username)||row.email||row.id),timestamp(row.created),status(row.status),cents(row.approved_deposits),measured(row.first_investment),cents(row.commissions)
    ])));
  }
  if(view==='deposits'){
   target.replaceChildren(summary([
    ['Approved total',cents(totals.approved_amount)],['Approved requests',totals.approved_count],
    ['Pending requests',totals.pending_count],['Rejected requests',totals.rejected_count]
   ]),table('Deposit history',['Status','Requested USD','Credited USD','Adjustment reason','Quoted crypto','Submitted','Transaction reference','Approved'],rows.map(row=>[
    status(row.status),cents(row.amount),measured(row.credit),row.adjustment_reason||'—',
    row.crypto+' '+assetName(row.asset)+' · '+row.network,when(row.created),row.tx||row.id,row.approved_at==null?'—':when(row.approved_at)
   ])));
  }
  if(view==='investments'){
   target.replaceChildren(table('Investment history',['Plan','Status','Invested','Credits paid','Next scheduled credit','Opened'],rows.map(row=>[
    (tiers.some(tier=>tier.id===row.plan_id)?'Plan '+row.plan_id:'Recorded plan')+(row.source==='base'?' · Base':''),
    status(row.status),cents(row.amount),measured(row.credits),row.next_credit_at==null?'—':when(row.next_credit_at),when(row.created)
   ])));
  }
  if(view==='withdrawals'){
   target.replaceChildren(table('Withdrawal history',['Status','Amount','Currency and network','Requested','Transaction reference'],rows.map(row=>[
    status(row.status),cents(row.amount),assetName(row.asset)+' · '+row.network,when(row.created),row.tx||row.id
   ])));
  }
 }

 return showList();
}
