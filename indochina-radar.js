"use strict";
const D=window.INDOCHINA_DATA,C=window.INDOCHINA_CONFIG;
const $=id=>document.getElementById(id);
const K={rail:["Vlak","#1478cc"],sleeperRail:["Vlak s lůžky","#693ac1"],bus:["Autobus / typ neuveden","#e05b15"],sleeperBus:["Spací autobus","#c92168"],nightBus:["Noční bus","#7155a9"],van:["Minibus / dodávka","#a7860d"],airport:["Letištní bus","#008c85"]};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateLocal=ts=>new Date(ts+7*3600000).toISOString().slice(0,10);
const stamp=(day,m)=>Date.parse(day+"T00:00:00+07:00")+m*60000;
const dayBack=(day,n)=>new Date(Date.parse(day+"T00:00:00Z")-n*86400000).toISOString().slice(0,10);
const clock=m=>String(Math.floor(m%1440/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0")+(m>=1440?" +"+Math.floor(m/1440)+" d":"");
const isRail=x=>x.mode==="rail"||x.mode==="sleeperRail";
function activeAt(now){const today=dateLocal(now),out=[];for(const x of D.services){for(let back=0;back<4;back++){const day=dayBack(today,back),os=x.offers.filter(o=>o.date===day);if(day<x.from||day>x.to||x.weekdays&&!x.weekdays.includes(new Date(day+"T00:00:00Z").getUTCDay())&&!os.length&&!x.confirmedDates?.includes(day))continue;
const ends=os.filter(o=>Number.isFinite(o.end)).map(o=>o.end),calls=x.calls.map(c=>[...c]);if(!isRail(x)&&ends.length){calls.at(-1)[1]=calls.at(-1)[2]=Math.max(...ends)}
if(now<stamp(day,calls[0][2])||now>=stamp(day,calls.at(-1)[1]))continue;let last=0;for(let i=0;i<calls.length;i++)if(stamp(day,calls[i][1])<=now)last=i;let name=calls[last][0],xy=D.city[name];if(xy)out.push({x,day,os,calls,last,name,xy,quality:os.length?"booking":x.quality});}}return out;}
function srcLink(k,label){const r=D.sourceCatalog[k];return r?'<a target="_blank" rel="noopener" href="'+esc(r[1])+'">'+esc(label||r[0])+'</a>':""}
function tripHtml(t){const {x,day,os,calls,last,quality}=t,first=calls[0],end=calls.at(-1),q=quality==="booking"?"Datovaná rezervační nabídka (snímek)":quality==="timetable"?"Zveřejněný jízdní řád":"Odhad podle zveřejněných odjezdů / nabídky";let h='<section class="trip"><strong style="color:'+K[x.mode][1]+'">'+esc(x.id)+' · '+esc(K[x.mode][0])+'</strong><p>'+esc(x.operator)+'<br>'+esc(first[0])+' → '+esc(end[0])+'</p><div class="sub">'+esc(q)+' · '+day+' · UTC+7</div><p>Poslední plánovaný bod: <b>'+esc(calls[last][0])+'</b> '+clock(calls[last][1])+'. '+(calls[last+1]?'Další: '+esc(calls[last+1][0])+' '+clock(calls[last+1][1])+(x.approxArrival?' (odhad)':''):'')+'</p>';
if(x.international)h+='<div class="sub">Mezinárodní spoj</div>';if(x.cl)h+='<div class="sub">'+esc(x.cl)+'</div>';
h+='<div class="sub">Poloha města / oblasti stanice, nikoli GPS. Zpoždění, skutečná rychlost a nástupiště nejsou známé.</div>';
if(os.length){h+='<div class="offerbox"><b>Rezervace pro '+day+'</b>';for(const o of os.slice(0,8)){h+='<p>'+esc(o.price||"Cena neuvedena")+(o.seatClass?" · "+esc(o.seatClass):"")+(o.serviceLabel?"<br>"+esc(o.serviceLabel):"")+(o.segment?' · cena za uvedený úsek':'')+(o.pickup||o.dropoff?'<br>'+esc(o.pickup||"")+' → '+esc(o.dropoff||""):'')+(Number.isFinite(o.end)?'<br>Příjezd '+clock(o.end):'')+'<br>'+srcLink(o.src,"Rezervační odkaz")+'</p>'}h+='<div class="sub">Cena a dostupnost se mohou změnit; nabídky se mohou překrývat.</div></div>'}
else{if(x.price)h+='<p class="sub">Orientační cena ze zdroje: '+esc(x.price)+'</p>';if(x.offers.length){let ds=[...new Set(x.offers.map(o=>o.date))];h+='<p class="sub">Doložené nabídky na '+ds.join(", ")+'. Dnešní opakování není potvrzené.</p>'+srcLink(x.offers[0].src,"Otevřít rezervační web");}}
for(let n of x.notes||[])h+='<p class="sub">'+esc(n)+'</p>';
if(x.pickup||x.dropoff)h+='<p class="sub">'+esc(x.pickup||"")+' → '+esc(x.dropoff||"")+'</p>';
h+='<table aria-label="Jízdní řád"><tbody>'+calls.map((c,i)=>'<tr><td>'+(i===last?"● ":"")+esc(c[0])+'</td><td>'+clock(c[1])+(c[2]!==c[1]?" / "+clock(c[2]):"")+(x.approxArrival&&i===calls.length-1?" ~":"")+'</td></tr>').join("")+'</tbody></table><p class="sub">Zdroj: '+srcLink(x.src)+(x.extraSources?.length?' · '+[...new Set(x.extraSources)].slice(0,3).map(k=>srcLink(k)).join(" · "):"")+'</p></section>';return h;}
function statsAt(now){const a=activeAt(now);return {active:a.length,rail:a.filter(t=>isRail(t.x)).length,bus:a.filter(t=>!isRail(t.x)).length,sleeper:a.filter(t=>["sleeperRail","sleeperBus","nightBus"].includes(t.x.mode)).length,international:a.filter(t=>t.x.international).length,booking:a.filter(t=>t.quality==="booking").length,estimate:a.filter(t=>t.quality==="pattern").length}}
function boot(){if(!D||!C||!window.L){$("status").textContent="Data nebo mapa se nepodařily načíst. Obnov stránku.";return}
for(let [n,color] of Object.values(K)){let el=document.createElement("span");let dot=document.createElement("i");dot.className="swatch";dot.style.background=color;el.append(dot,document.createTextNode(n));$("legend").append(el)}
const map=L.map("map",{preferCanvas:true,zoomControl:false,worldCopyJump:true,minZoom:3,maxZoom:19,touchZoom:true,scrollWheelZoom:true,dragging:true});map.fitBounds(C.bounds,{padding:[10,10]});
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap contributors"}).addTo(map);
const layer=L.layerGroup().addTo(map);
const num=n=>n.toLocaleString("cs-CZ"),dated=D.services.filter(x=>x.offers.some(o=>o.date>=D.coverage.from&&o.date<=D.coverage.to)).length;
function render(){const now=Date.now(),a=activeAt(now),s=statsAt(now),today=dateLocal(now);
$("count").textContent=num(a.length)+" právě dle JŘ / nabídek";
$("status").textContent=s.rail+" vlakových · "+s.bus+" busových záznamů · "+s.sleeper+" spací/noční · "+s.international+" mezinár. · "+s.booking+" datovaných · "+s.estimate+" odhadů · databáze "+num(D.services.length)+" záznamů ("+dated+" s datovanou nabídkou) · "+new Date(now).toLocaleTimeString("cs-CZ",{timeZone:"Asia/Vientiane"})+" ICT. Poslední plánovaný bod (ne GPS); ne unikátní počet vozidel. "+(today>D.coverage.to?"Platnost uložených dat skončila.":"Částečné pokrytí do 31. 12.; přestupní nabídky se překrývají, ceny a volná místa se mění.");
if(D.expectedTotal&&D.services.length!==D.expectedTotal)$("status").textContent+=" · ČÁST DAT SE NENAČETLA";if(map._popup?.isOpen())return;layer.clearLayers();let groups=new Map();
for(const t of a){let k=t.name;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(t)}
for(const [name,g] of groups){let counts={};for(const t of g)counts[t.x.mode]=(counts[t.x.mode]||0)+1;let dots=Object.entries(counts).map(([m,n])=>'<span class="dot '+(n>99?"wide":n>1?"big":"")+'" style="background:'+K[m][1]+'">'+(n>1?n:"")+'</span>').join("");let width=Object.values(counts).reduce((s,n)=>s+(n>99?30:n>1?23:13),0);let icon=L.divIcon({className:"dotgroup",html:dots,iconSize:[width,25],iconAnchor:[width/2,12]});let marker=L.marker(g[0].xy,{icon,keyboard:true,title:name+" · "+g.length+" spojů"}).addTo(layer);marker.bindPopup(()=>'<div class="pop"><b>'+esc(name)+' · '+g.length+' spojů</b><div class="sub">Přibližné místo podle jízdního řádu. Kliknutím mimo okno se vrátíš do mapy.</div>'+g.sort((a,b)=>(b.quality==="booking")-(a.quality==="booking")||a.x.mode.localeCompare(b.x.mode)||a.calls[0][2]-b.calls[0][2]).map(tripHtml).join("")+'</div>',{maxWidth:305,closeButton:false,autoPanPadding:[15,15]});}}
map.on("popupclose",render);render();setInterval(render,30000);
}
if(typeof document!=="undefined")boot();
