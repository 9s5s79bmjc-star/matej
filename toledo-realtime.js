(function(){
let snapshot=null,busy=false;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function refresh(){if(busy)return;busy=true;try{for(const u of [new URL('toledo-data/realtime.json',location.href).href,'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/toledo-data/realtime.json']){try{let r=await fetch(u,{cache:'no-store'});if(!r.ok)continue;let d=await r.json();if(d.stops&&d.updated){snapshot=d;break}}catch(e){}}}finally{busy=false}}
function lookup(id){let a=snapshot?.stops?.[String(id)];if(!a)return null;let age=(Date.now()-Date.parse(a.at))/60000;if(!Number.isFinite(age)||age< -1)return null;return {...a,age}}
function label(id){let a=lookup(id);if(!a||a.age>5||a.status!=='ok')return '';return a.arrivals.slice(0,2).map(x=>x.line+' '+x.minutes+' min').join(' · ')+' (při měření)'}
function html(id,route){let a=lookup(id);if(!a)return '<p>Příjezdy online: —</p>';let time=new Date(a.at).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'});let rows=(a.arrivals||[]).filter(x=>!route||x.line.toUpperCase()===String(route).toUpperCase());return '<div class="rt-mini"><strong>Odhady příjezdů</strong> · '+esc(time)+(a.age>5?' · starší údaj':'')+(a.status==='over40'?'<p>Čekání přes 40 min</p>':rows.length?'<p>'+rows.slice(0,4).map(r=>esc(r.line)+' '+esc(r.minutes)+' min').join(' · ')+'</p>':'<p>—</p>')+'</div>'}
window.ToledoRT={refresh,label,html};refresh();setInterval(()=>{if(!document.hidden)refresh()},60000)
})();