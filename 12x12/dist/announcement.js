import {api,element} from './cashier-api.js';

const labels={en:['Announcement','Dismiss announcement'],fr:['Annonce','Fermer l’annonce'],zh:['公告','关闭公告']};
let banner, displayedNotice, dismissed, started=false, requestVersion=0;

function hideBanner(){
 banner?.remove();
 banner=null;
 displayedNotice=null;
}

function showAnnouncement({viewerId,announcement}){
 if(!announcement){hideBanner();return;}
 const key='12x12-announcement-dismissed:'+viewerId;
 const dismissal=key+':'+announcement.id;
 let previouslyDismissed=false;
 try{previouslyDismissed=localStorage.getItem(key)===announcement.id;}catch{}
 if(dismissed===dismissal||previouslyDismissed){hideBanner();return;}
 if(displayedNotice===dismissal)return;
 hideBanner();

 if(!document.getElementById('announcement-styles')){
  const styles=element('link');
  styles.id='announcement-styles';
  styles.rel='stylesheet';
  styles.href='/announcement.css';
  document.head.append(styles);
 }
 const [title,closeLabel]=labels[document.documentElement.lang]||labels.en;
 banner=element('aside',null,'site-announcement');
 banner.setAttribute('aria-label',title);
 const content=element('div',null,'site-announcement-content');
 const message=element('p',null,'site-announcement-message');
 message.setAttribute('role','status');
 content.append(element('strong',title),message);
 const close=element('button','×','site-announcement-close');
 close.type='button';
 close.setAttribute('aria-label',closeLabel);
 close.onclick=()=>{
  dismissed=dismissal;
  try{localStorage.setItem(key,announcement.id);}catch{}
  hideBanner();
 };
 banner.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
   event.stopPropagation();
   close.click();
  }
 });
 banner.append(content,close);
 document.body.append(banner);
 message.textContent=announcement.message;
 displayedNotice=dismissal;
}

async function refreshAnnouncement(){
 const current=++requestVersion;
 try{
  const response=await api('manual/announcement');
  if(current===requestVersion)showAnnouncement(response);
 }catch(error){
  if(current===requestVersion&&error.status===401)hideBanner();
 }
}

export function startAnnouncements(){
 if(started)return;
 started=true;
 const refreshIfVisible=()=>{
  if(document.visibilityState==='visible')void refreshAnnouncement();
 };
 window.addEventListener('12x12-announcement-changed',refreshIfVisible);
 window.addEventListener('pagehide',()=>{
  requestVersion++;
  hideBanner();
 });
 window.addEventListener('pageshow',event=>{
  if(event.persisted)refreshIfVisible();
 });
 document.addEventListener('visibilitychange',refreshIfVisible);
 setInterval(refreshIfVisible,60_000);
 void refreshAnnouncement();
}
