import * as chain from './chain.js';

(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var ZONES=['Lusaka, Kamwala','Lusaka, Soweto Market','Kitwe, Chisokone','Ndola, Masala','Nairobi, Gikomba','Lagos, Balogun'];
var LEVELS=[{mm:20,price:0.8,name:'Light rain',desc:'20 mm or more in a day'},{mm:35,price:0.5,name:'Heavy rain',desc:'35 mm or more in a day'},{mm:50,price:0.3,name:'Storm',desc:'50 mm or more in a day'}];
var PAYOUT=5, KEY='tend-v2';
var APP_VIEWS=['app','cover','payouts','pool','profile'];
function fresh(){return {user:null,in:false,bal:0,cover:null,poolBal:0,members:0,daysPaid:0,history:[],
  rainWeek:[0,0,0,0,0,0,0],readings:[],lastAlert:''};}
var S=load();
function load(){try{var r=localStorage.getItem(KEY);if(r){var o=JSON.parse(r);if(o&&typeof o==='object')return Object.assign(fresh(),o)}}catch(e){}return fresh()}
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}}
var CUR={USD:{sym:'$',dec:2,word:'dollars'},ZMW:{sym:'K',dec:2,word:'kwacha'},KES:{sym:'KSh ',dec:0,word:'shillings'},NGN:{sym:'\u20A6',dec:0,word:'naira'}};
var RATES={USD:1,ZMW:22,KES:129,NGN:1500};
function curFor(zone){var c=String(zone||'').split(',')[0];return c==='Nairobi'?'KES':c==='Lagos'?'NGN':'ZMW'}
function curCode(){var c=S.user&&S.user.cur;return CUR[c]?c:curFor(S.user&&S.user.zone)}
function money(n){var c=curCode(),i=CUR[c],v=Number(n)*RATES[c];
  return i.sym+v.toLocaleString('en-US',{minimumFractionDigits:i.dec,maximumFractionDigits:i.dec})}
function moneyWords(n){var c=curCode(),v=Math.round(Number(n)*RATES[c]);return v+' '+CUR[c].word}
(function loadRates(){try{var r=JSON.parse(localStorage.getItem('tend-rates')||'null');if(r&&r.r){for(var k in r.r)if(RATES[k]&&r.r[k]>0)RATES[k]=r.r[k]}
  if(r&&Date.now()-r.t<432e5)return}catch(e){}
  try{fetch('https://open.er-api.com/v6/latest/USD').then(function(x){return x.json()}).then(function(j){if(!j||!j.rates)return;var o={};['ZMW','KES','NGN'].forEach(function(k){if(j.rates[k]>0){RATES[k]=j.rates[k];o[k]=j.rates[k]}});
    try{localStorage.setItem('tend-rates',JSON.stringify({t:Date.now(),r:o}))}catch(e){}}).catch(function(){})}catch(e){}})();
/* light and dark */
function themeNow(){var t=document.documentElement.getAttribute('data-theme');return t||(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}
function setTheme(m){var d=document.documentElement;if(m==='light'||m==='dark')d.setAttribute('data-theme',m);else d.removeAttribute('data-theme');
  try{if(m)localStorage.setItem('tend-theme',m);else localStorage.removeItem('tend-theme')}catch(e){}themeBtn()}
function themeBtn(){var b=document.getElementById('theme-toggle');if(b)b.textContent=themeNow()==='dark'?'Light':'Dark'}
(function(){var b=document.getElementById('theme-toggle');if(b)b.addEventListener('click',function(){setTheme(themeNow()==='dark'?'light':'dark')});themeBtn()})();
function today(){return new Date().toISOString().slice(0,10)}
function addr(){var c='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz',s='';for(var i=0;i<44;i++)s+=c[Math.floor(Math.random()*c.length)];return s}
function sig(){return addr()+addr().slice(0,44)}
function short(a){return a?a.slice(0,4)+'...'+a.slice(-4):'-'}
function esc(t){var d=document.createElement('div');d.textContent=String(t);return d.innerHTML}
function dateLabel(ts){return new Date(ts).toLocaleDateString('en-GB',{day:'numeric',month:'short'})}
function coverActive(){return !!(S.cover&&S.cover.until>Date.now())}
function threshold(){return coverActive()?S.cover.mm:35}

/* toast + modal */
var tT;function toast(m){var r=$('#toast-root');r.innerHTML='<div class="toast">'+esc(m)+'</div>';clearTimeout(tT);tT=setTimeout(function(){r.innerHTML=''},3200)}
var lastFocus=null;
function modal(html){lastFocus=document.activeElement;var r=$('#modal-root');r.innerHTML='<div class="overlay" id="ov"><div class="sheet" role="dialog" aria-modal="true">'+html+'</div></div>';
  var f=$('.sheet button',r);if(f)f.focus();$('#ov').addEventListener('click',function(e){if(e.target.id==='ov')closeModal()});return r}
function closeModal(){$('#modal-root').innerHTML='';if(lastFocus&&lastFocus.focus)try{lastFocus.focus()}catch(e){}}
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&$('#ov'))closeModal()});

/* voice */
function alertText(){var n=S.user?S.user.name:'friend',z=S.user?S.user.zone.split(', ')[1]:'your area';
  return S.user&&S.user.lang==='ny'?'Muli bwanji '+n+'. Mvula yagwa kwambiri lero. Malipiro anu a madola '+PAYOUT+' afika.'
   :'Hello '+n+'. It rained heavily in '+z+' today. Your payout of '+moneyWords(PAYOUT)+' has arrived.'}
var audio=null;
function syncMember(){var u=S.user;if(!u||u.phone==='0971234567')return;postApi('/api/member',{wallet:u.wallet,name:u.name,work:u.work,area:u.zone,lang:u.lang,currency:curCode()}).catch(function(){})}
function postApi(path,body){return fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})}
function deviceVoice(t){try{if(!('speechSynthesis' in window))return;speechSynthesis.cancel();var u=new SpeechSynthesisUtterance(t);u.lang=S.user.lang==='ny'?'ny':'en-GB';u.rate=.95;speechSynthesis.speak(u)}catch(e){}}
function speak(t){if(!S.user||S.user.sound==='off')return;
  try{if(audio){audio.pause();audio=null}}catch(e){}
  postApi('/api/voice',{text:t,lang:S.user.lang==='ny'?'ny':'en'}).then(function(r){if(!r.ok)throw 0;return r.blob()}).then(function(b){audio=new Audio(URL.createObjectURL(b));return audio.play()}).catch(function(){deviceVoice(t)})}

/* routing */
function go(n){if(location.hash==='#'+n)route();else location.hash=n}
function route(){
  var n=(location.hash||'#home').slice(1)||'home';
  var known=['home','signin','join'].concat(APP_VIEWS);
  if(known.indexOf(n)<0)n='home';
  if(APP_VIEWS.indexOf(n)>=0&&(!S.user||!S.in)){n='signin';history.replaceState(null,'','#signin')}
  $$('.screen').forEach(function(s){s.hidden=true});
  var isApp=APP_VIEWS.indexOf(n)>=0;
  $('#s-'+(isApp?'app':n)).hidden=false;
  if(isApp){$$('.view').forEach(function(v){v.hidden=true});$('#v-'+n).hidden=false;
    $$('.side .nav,.tabs button').forEach(function(b){if(b.dataset.go===n)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
    render(n);refresh()}
  if(n==='join')joinStep(1);
  if(n==='signin')siReset();
  window.scrollTo(0,0);
}
document.addEventListener('click',function(e){
  var j=e.target.closest('[data-jump]');if(j){e.preventDefault();var t=document.getElementById(j.dataset.jump);if(t)t.scrollIntoView({behavior:'smooth'});return}
  var g=e.target.closest('[data-go]');if(g){e.preventDefault();var d=g.dataset.go;
    if(d==='signin'&&S.user&&S.in&&$('#s-home')&&!$('#s-home').hidden)d='app';go(d)}
});
window.addEventListener('hashchange',route);

/* sign in */
var siStep=1;
function siReset(){siStep=1;$('#si-code-wrap').hidden=true;$('#si-btn').textContent='Send me a code';$('#si-err').textContent='';$('#si-code').value='';
  if(!$('#si-demo')){var b=document.createElement('button');b.id='si-demo';b.type='button';b.className='btn ghost block';b.style.marginTop='.8rem';b.textContent='Try the demo account (Mary)';$('#f-signin').appendChild(b);
    b.addEventListener('click',function(){if(!S.user){var w=chain.newWallet();S.user={name:'Mary',phone:'0971234567',work:'Market stall trader',zone:ZONES[0],lang:'en',sound:'on',wallet:w.address,secret:w.secret}}S.in=true;save();toast('Signed in as '+S.user.name);go('app')})}}
$('#f-signin').addEventListener('submit',function(e){e.preventDefault();var err=$('#si-err');err.textContent='';
  var digits=$('#si-phone').value.replace(/\D/g,'');
  if(siStep===1){if(digits.length<9){err.textContent='Enter your full phone number, at least 9 digits.';return}
    siStep=2;$('#si-code-wrap').hidden=false;$('#si-btn').textContent='Sign in';$('#si-code').focus();toast('Demo code sent. Type any 6 digits.');return}
  if($('#si-code').value.replace(/\D/g,'').length!==6){err.textContent='Type the 6-digit code.';return}
  if(S.user&&S.user.phone.replace(/\D/g,'')===digits){S.in=true;save();toast('Welcome back, '+S.user.name);go('app')}
  else{toast('No account with that number yet. Let us set one up.');go('join');$('#j-phone').value=$('#si-phone').value}
});

/* join */
var J={};
function joinStep(n){['j1','j2','j3'].forEach(function(id,i){$('#'+id).hidden=(i+1!==n)});['d1','d2','d3'].forEach(function(id,i){$('#'+id).className=(i+1<=n)?'on':''});
  if(n===1){$('#j1-err').textContent=''}
  if(n===3){J.w=J.w||chain.newWallet();$('#j-addr').textContent=short(J.w.address);var rows=$$('#j3 .receipt .row b');if(rows[1])rows[1].textContent='Add free test money next'}}
function fillZones(sel){sel.innerHTML=ZONES.map(function(z){return '<option>'+esc(z)+'</option>'}).join('')}
fillZones($('#j-zone'));fillZones($('#pr-zone'));
$('#j1-next').addEventListener('click',function(){var nm=$('#j-name').value.trim(),ph=$('#j-phone').value.replace(/\D/g,'');var err=$('#j1-err');
  if(!nm){err.textContent='Please type your first name.';return}if(ph.length<9){err.textContent='Enter your full phone number, at least 9 digits.';return}
  J.name=nm;J.phone=$('#j-phone').value.trim();J.work=$('#j-work').value;joinStep(2)});
$('#j2-back').addEventListener('click',function(){joinStep(1)});
$('#j2-next').addEventListener('click',function(){J.zone=$('#j-zone').value;J.lang=$('#j-lang').value;joinStep(3)});
$('#j3-go').addEventListener('click',function(){S.user={name:J.name,phone:J.phone,work:J.work,zone:J.zone,lang:J.lang,sound:'on',wallet:J.w.address,secret:J.w.secret};
  S.in=true;S.bal=0;S.cover=null;S.history=[];save();J={};syncMember();toast('Welcome to Tend, '+S.user.name);go('app');tryFundQuietly()});

/* render */
var pickMM=35;
function render(n){
  var u=S.user;$('#greet').textContent='Hello, '+u.name;$('#avatar').textContent=u.name.charAt(0).toUpperCase();
  $('#greet-day').textContent=new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  ({app:rHome,cover:rCover,payouts:rPayouts,pool:rPool,profile:rProfile})[n]()}
function rHome(){
  var slot=$('#status-slot');
  if(coverActive()){var c=S.cover;
    slot.innerHTML='<div class="status"><svg class="cloud"><use href="#cloud"/></svg><div class="label">My cover</div><h2>Covered today ☂️</h2>'+
     '<p style="color:#CFE0F3">If '+c.mm+' mm of rain or more falls in '+esc(S.user.zone)+', you are paid automatically.</p>'+
     '<div class="meta"><span><small>Payout</small>'+money(PAYOUT)+' per rain day</span><span><small>Rain level</small>'+c.mm+' mm</span><span><small>Covered until</small>'+dateLabel(c.until)+'</span></div></div>'}
  else{slot.innerHTML='<div class="status off"><div class="label">My cover</div><h2>Not covered yet</h2><p class="mute">Pick a rain level and pay a few cents a week. Your payout is automatic.</p><div class="cta"><button class="btn" data-go="cover">Get cover</button></div></div>'}
  $('#h-bal').textContent=money(S.bal);
  $('#h-paid').textContent=money(S.cover?S.cover.paid:0);
  $('#h-paid-n').textContent=S.cover&&S.cover.paid>0?'Paid from the shared pool':'No rain days yet';
  $('#h-zone').textContent=S.user.zone.split(', ')[1];
  var th=threshold();$('#h-line').textContent='Your level: '+th+' mm';
  var g=$('#gauge'),max=80,days=['M','T','W','T','F','S','S'],now=new Date().getDay();
  g.innerHTML=S.rainWeek.map(function(v,i){var d=(now-(6-i)+14)%7;var lbl=days[(d+6)%7];
    return '<div class="bar'+(v>=th?' hit':'')+'" style="height:'+Math.max(5,v/max*100)+'%" title="'+v+' mm"><span>'+(i===6?'Today':lbl)+'<br>'+v+'</span></div>'}).join('')+
    '<div class="line" style="bottom:'+(th/max*100)+'%"></div>';
  rainHint()}
function rainHint(){var v=+$('#rain').value;$('#rain-val').textContent=v+' mm';var th=threshold();
  $('#rain-hint').textContent=v>=th?(coverActive()?'This will trigger your payout.':'Enough for a payout, but you have no cover.'):'Below your '+th+' mm level. No payout.'}
$('#rain').addEventListener('input',rainHint);

/* live data from Solana */
var busy=false,refreshing=false;
function currentView(){var n=(location.hash||'').slice(1);return APP_VIEWS.indexOf(n)>=0?n:null}
function refresh(){
  if(!S.user||!S.in||refreshing)return;refreshing=true;
  chain.readState(S.user.wallet).then(function(st){
    S.bal=st.balance/1e7;S.poolBal=st.poolSpendable/1e7;
    if(st.pool){S.members=st.pool.members;S.daysPaid=st.pool.payoutsMade}
    if(st.policy){var p=st.policy;S.cover={mm:p.thresholdMm,zone:p.zoneId,until:p.expiresAt*1000,paid:p.totalPaidLamports/1e7}}else{S.cover=null}
    save();var v=currentView();if(v&&v!=='profile'&&!busy)render(v);
    return chain.listReadings(30).then(function(rs){var z=S.cover?S.cover.zone:Math.max(0,ZONES.indexOf(S.user.zone));
      var mine=rs.filter(function(r){return r.zone===z}).slice(0,7).reverse().map(function(r){return r.mm});while(mine.length<7)mine.unshift(0);S.rainWeek=mine;
      S.readings=rs.slice(0,6).map(function(r){var d=new Date(r.day*1000);return {zone:ZONES[r.zone]||'Area '+r.zone,mm:r.mm,note:'Recorded on Solana',when:d.toLocaleDateString(undefined,{day:'numeric',month:'short'}),mine:r.zone===z}});
      save();var v2=currentView();if(v2&&v2!=='profile'&&!busy)render(v2)}).catch(function(){})
  }).catch(function(){toast('Could not reach the test network. Showing saved numbers.')}).then(function(){refreshing=false});
}
window.addEventListener('focus',refresh);
function proofLink(sig){return '<a href="'+chain.explorer(sig)+'" target="_blank" rel="noopener">View on Solana Explorer</a>'}
function copyText(t){try{navigator.clipboard.writeText(t).then(function(){toast('Copied')},function(){toast('Press and hold the text to copy')})}catch(e){toast('Select the text to copy')}}

/* simulate a rain day (demo). The server records it and pays out if the rules are met. */
$('#send-rain').addEventListener('click',function(){
  var btn=this,v=+$('#rain').value,covered=coverActive(),eligible=covered&&v>=S.cover.mm;
  var zone=S.cover?S.cover.zone:Math.max(0,ZONES.indexOf(S.user.zone));
  busy=true;btn.disabled=true;btn.textContent='Recording on Solana...';
  postApi('/api/rain',{wallet:S.user.wallet,mm:v}).then(function(x){return x.json().then(function(j){if(!j.ok)throw new Error(j.error||'Something went wrong');return j})}).then(function(r){eligible=!!r.paid;
    S.rainWeek=S.rainWeek.slice(1).concat([v]);
    S.readings.unshift({zone:ZONES[zone]||S.user.zone,mm:v,note:eligible?'Your payout was sent':'Your test reading',when:'Just now',mine:true,sig:r.sig});S.readings=S.readings.slice(0,6);
    if(eligible){S.lastAlert=alertText();S.history.unshift({t:Date.now(),kind:'payout',title:'Rain day payout',sub:v+' mm in '+(ZONES[zone]||''),amt:PAYOUT,sig:r.sig})}
    save();busy=false;refresh();
    if(eligible){
      modal('<div class="big" aria-hidden="true">☂️</div><h2 style="text-align:center">Payout sent</h2><p class="amt in" style="text-align:center;font-size:2.4rem;margin-block:.2rem">+ '+money(PAYOUT)+'</p>'+
        '<p class="mute" style="text-align:center;margin-bottom:1rem">It rained '+v+' mm in '+esc(ZONES[zone]||'')+'.</p>'+
        '<div class="receipt"><div class="label" style="margin-bottom:.3rem">Voice message</div><p>'+esc(S.lastAlert)+'</p></div>'+
        '<div class="receipt" style="margin-top:.6rem"><div class="row"><span>Paid from</span><b>Shared pool</b></div><div class="row"><span>Proof</span><b>'+proofLink(r.sig)+'</b></div></div>'+
        '<div style="display:flex;gap:.6rem;margin-top:1rem"><button class="btn ghost" id="m-play">Play again</button><button class="btn block" id="m-ok">Done</button></div>');
      $('#m-play').onclick=function(){speak(S.lastAlert)};$('#m-ok').onclick=closeModal;speak(S.lastAlert)}
    else if(!covered&&v>=20){
      modal('<h2>Heavy rain, but no cover</h2><p class="mute" style="margin-bottom:1rem">'+v+' mm fell in '+esc(ZONES[zone]||'')+'. Without cover there is no payout. Get cover now to be protected next time.</p><button class="btn block" id="m-cover">Get cover</button><button class="btn ghost block" id="m-x" style="margin-top:.6rem">Not now</button>');
      $('#m-cover').onclick=function(){closeModal();go('cover')};$('#m-x').onclick=closeModal}
    else toast(v+' mm recorded on Solana. Not enough rain for a payout.');
  }).catch(function(e){busy=false;toast(e&&e.message&&!/fetch|Network|JSON/i.test(e.message)?e.message:'Could not reach the server. Try again.')}).then(function(){btn.disabled=false;btn.textContent='Simulate rain day'});
});

/* free test money */
function faucetHelp(){
  modal('<h2>Get free test money</h2><p class="mute" style="margin-bottom:.8rem">The quick faucet is busy. Use the official free one:</p>'+
    '<ol style="padding-left:1.2rem;margin:0 0 1rem"><li>Copy your wallet address below.</li><li>Open faucet.solana.com, choose <b>Devnet</b>, paste the address and ask for 1 SOL.</li><li>Come back and tap the refresh button.</li></ol>'+
    '<div class="receipt"><div class="mono">'+esc(S.user.wallet)+'</div></div>'+
    '<button class="btn block" id="m-copy" style="margin-top:1rem">Copy address</button>'+
    '<a class="btn ghost block" href="https://faucet.solana.com" target="_blank" rel="noopener" style="margin-top:.6rem">Open faucet.solana.com</a>'+
    '<button class="btn ghost block" id="m-ref" style="margin-top:.6rem">I got it, refresh</button>');
  $('#m-copy').onclick=function(){copyText(S.user.wallet)};$('#m-ref').onclick=function(){closeModal();refresh()}}
function fundWallet(quiet){
  postApi('/api/faucet',{wallet:S.user.wallet}).then(function(r){return r.json()}).then(function(j){if(!j.ok)throw 0;if(!quiet)toast(j.already?'You already have test money':'Test money added');setTimeout(refresh,1500)})
    .catch(function(){chain.airdrop(S.user.wallet,0.5).then(function(){if(!quiet)toast('Test money added');refresh()}).catch(function(){if(!quiet)faucetHelp()})})}
function tryFundQuietly(){setTimeout(function(){if(S.user)fundWallet(true)},300)}
$('#h-faucet').addEventListener('click',function(){toast('Asking the test faucet...');fundWallet(false)});

/* cover */
var pickMM=35;
function rCover(){
  var a=$('#cover-active'),has=!!S.cover;if(has)pickMM=S.cover.mm;
  if(coverActive()){a.innerHTML='<div class="item"><div><b>Active: '+S.cover.mm+' mm level</b><span class="mute">Until '+dateLabel(S.cover.until)+' in '+esc(ZONES[S.cover.zone]||S.user.zone)+'</span></div><span class="pill ok">Covered</span></div>';$('#cover-title').textContent='Add more weeks'}
  else if(has){a.innerHTML='<div class="item"><div><b>Your cover ended</b><span class="mute">Add weeks to start again at your '+S.cover.mm+' mm level.</span></div><span class="pill warn">Ended</span></div>';$('#cover-title').textContent='Add more weeks'}
  else{a.innerHTML='';$('#cover-title').textContent='Choose how much rain counts'}
  $('#buy').textContent=has?'Pay and add weeks':'Pay and start cover';
  $('#levels').innerHTML=LEVELS.map(function(l){return '<button type="button" data-mm="'+l.mm+'" aria-pressed="'+(l.mm===pickMM)+'"'+(has&&l.mm!==pickMM?' disabled style="opacity:.45;cursor:not-allowed"':'')+'><span><b>'+l.name+'</b><span class="mute">'+l.desc+'. Payout '+money(PAYOUT)+'.</span></span><span class="amt">'+money(l.price)+'<small class="mute">/wk</small></span></button>'}).join('')+(has?'<p class="mute" style="font-size:.85rem">Your rain level stays the same while you have a policy.</p>':'');
  $$('#levels button').forEach(function(b){b.onclick=function(){if(has)return;pickMM=+b.dataset.mm;rCover()}});quote();$('#cover-err').textContent=''}
function lvl(){return LEVELS.filter(function(l){return l.mm===pickMM})[0]||LEVELS[1]}
function quote(){var w=+$('#weeks').value,l=lvl(),t=Math.round(l.price*w*100)/100,has=!!S.cover;
  $('#quote').innerHTML='<div class="row"><span>'+l.name+' ('+l.mm+' mm)</span><b>'+money(l.price)+' per week</b></div><div class="row"><span>Weeks</span><b>'+w+'</b></div><div class="row"><span>Area</span><b>'+esc(has?(ZONES[S.cover.zone]||S.user.zone):S.user.zone)+'</b></div>'+(has?'':'<div class="row"><span>One-time account setup</span><b>about $0.20</b></div>')+'<div class="row" style="border-top:1px solid var(--line);margin-top:.3rem;padding-top:.5rem"><span>Cover cost</span><b>'+money(t)+'</b></div><div class="row"><span>Your wallet</span><b>'+money(S.bal)+'</b></div>';return t}
$('#weeks').addEventListener('change',quote);
$('#buy').addEventListener('click',function(){var t=quote(),l=lvl(),w=+$('#weeks').value,err=$('#cover-err'),has=!!S.cover,need=t+(has?0.05:0.3);
  if(S.bal<need){err.textContent='Your wallet has '+money(S.bal)+' and this needs about '+money(need)+'. Get free test dollars on the Home screen first.';return}
  err.textContent='';
  modal('<h2>Approve payment</h2><p class="mute" style="margin-bottom:1rem">Your wallet will send <b>'+money(t)+'</b> to the shared pool.</p><div class="receipt"><div class="row"><span>From</span><b class="mono">'+short(S.user.wallet)+'</b></div><div class="row"><span>To</span><b>Tend shared pool</b></div><div class="row"><span>Amount</span><b>'+money(t)+' test money</b></div></div><button class="btn block" id="m-ok" style="margin-top:1rem">Approve</button><button class="btn ghost block" id="m-x" style="margin-top:.6rem">Cancel</button>');
  $('#m-x').onclick=closeModal;
  $('#m-ok').onclick=function(){var b=$('#m-ok');b.disabled=true;b.textContent='Confirming on Solana...';busy=true;
    var base=coverActive()?S.cover.until:Date.now(),zone=Math.max(0,ZONES.indexOf(S.user.zone));
    chain.buyCover(S.user.secret,zone,l.mm,w,has).then(function(sig){
      S.history.unshift({t:Date.now(),kind:'out',title:'Cover payment',sub:l.name+', '+w+' week'+(w>1?'s':''),amt:-t,sig:sig});save();busy=false;refresh();
      modal('<div class="big" aria-hidden="true">☂️</div><h2 style="text-align:center">You are covered</h2><p class="mute" style="text-align:center;margin-bottom:1rem">Until about '+dateLabel(base+w*7*864e5)+'. If '+l.mm+' mm or more falls in your area, '+money(PAYOUT)+' is sent to you.</p><div class="receipt"><div class="row"><span>Proof</span><b>'+proofLink(sig)+'</b></div></div><button class="btn block" id="m-home" style="margin-top:1rem">Go to home</button>');
      $('#m-home').onclick=function(){closeModal();go('app')};
    }).catch(function(e){busy=false;closeModal();err.textContent=chain.friendly(e)})}});

/* payouts */
function rPayouts(){var h=$('#history');
  if(!S.history.length){h.innerHTML='<div class="empty"><p>Nothing here yet.</p><button class="btn" data-go="cover" style="margin-top:.8rem">Get cover</button></div>';return}
  h.innerHTML=S.history.map(function(x){var inn=x.amt>0;return '<div class="item"><div><b>'+esc(x.title)+'</b><span class="mute">'+esc(x.sub)+' · '+dateLabel(x.t)+(x.sig?' · <a href="'+chain.explorer(x.sig)+'" target="_blank" rel="noopener">proof</a>':'')+'</span></div><span class="amt'+(inn?' in':'')+'">'+(inn?'+ ':'- ')+money(Math.abs(x.amt))+'</span></div>'}).join('')}

/* pool */
function rPool(){$('#p-bal').textContent=money(S.poolBal);var days=Math.floor(S.poolBal/PAYOUT);
  $('#p-meter').style.width=Math.min(100,S.poolBal/Math.max(1,S.poolBal+PAYOUT*20)*100)+'%';
  $('#p-health').textContent='Enough to pay '+days+' more rain day'+(days===1?'':'s')+'. '+(days>100?'The pool is healthy.':days>10?'The pool is okay.':'The pool is getting low.');
  $('#p-mem').textContent=S.members;$('#p-days').textContent=S.daysPaid;
  $('#readings').innerHTML=S.readings.length?S.readings.map(function(r){return '<div class="item"><div><b>'+esc(r.zone)+'</b><span class="mute">'+esc(r.when)+(r.sig?' · <a href="'+chain.explorer(r.sig)+'" target="_blank" rel="noopener">proof</a>':'')+'</span></div><div style="text-align:right"><b class="amt">'+r.mm+' mm</b><span class="pill '+(r.mine?'sun':'')+'">'+esc(r.note)+'</span></div></div>'}).join(''):'<div class="empty">No rain readings yet. Readings recorded on Solana appear here.</div>'}

/* profile */
function rProfile(){var u=S.user;$('#pr-name').textContent=u.name;$('#pr-phone').textContent=u.phone;$('#pr-work').textContent=u.work;$('#pr-addr').textContent=short(u.wallet);
  $('#pr-zone').value=u.zone;$('#pr-lang').value=u.lang;$('#pr-sound').value=u.sound;$('#pr-cur').value=curCode();var tm='';try{tm=localStorage.getItem('tend-theme')||''}catch(e){}$('#pr-theme').value=tm}
$('#pr-save').addEventListener('click',function(){S.user.zone=$('#pr-zone').value;S.user.lang=$('#pr-lang').value;S.user.sound=$('#pr-sound').value;S.user.cur=$('#pr-cur').value;setTheme($('#pr-theme').value);save();syncMember();toast('Saved');refresh()});
$('#replay').addEventListener('click',function(){var t=S.lastAlert||alertText();modal('<h2>Voice message</h2><div class="receipt"><p>'+esc(t)+'</p></div><p class="mute" style="margin-block:.8rem;font-size:.85rem">This uses your device voice. Natural ElevenLabs voices are planned.</p><button class="btn block" id="m-ok">Close</button>');$('#m-ok').onclick=closeModal;speak(t)});
$('#signout').addEventListener('click',function(){S.in=false;save();toast('Signed out');go('home')});

var bar=$('#signout').parentNode;
function extraBtn(label,fn){var b=document.createElement('button');b.className='btn ghost';b.textContent=label;b.addEventListener('click',fn);bar.appendChild(b)}
extraBtn('Copy wallet address',function(){copyText(S.user.wallet)});
extraBtn('Back up wallet key',function(){modal('<h2>Your wallet key</h2><p class="mute" style="margin-bottom:.8rem">This key controls your test wallet. Keep it private. It only holds test money.</p><div class="receipt"><div class="mono" id="m-key">'+esc(JSON.stringify(S.user.secret))+'</div></div><button class="btn block" id="m-copy" style="margin-top:1rem">Copy key</button><button class="btn ghost block" id="m-ok" style="margin-top:.6rem">Close</button>');$('#m-copy').onclick=function(){copyText(JSON.stringify(S.user.secret))};$('#m-ok').onclick=closeModal});
extraBtn('Reset demo data',function(){modal('<h2>Reset everything on this device?</h2><p class="mute" style="margin-bottom:1rem">This removes your test wallet and saved data from this browser. Back up your wallet key first if you want it again.</p><button class="btn dark block" id="m-yes">Yes, reset</button><button class="btn ghost block" id="m-no" style="margin-top:.6rem">Keep my data</button>');$('#m-no').onclick=closeModal;$('#m-yes').onclick=function(){S=fresh();save();closeModal();toast('Reset done');go('home')}});

route();
})();