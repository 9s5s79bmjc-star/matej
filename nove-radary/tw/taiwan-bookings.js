/* Taiwan: official links and fixed published departure boards. No booking or GPS claims. */
(function(){
"use strict";
const safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const links={
  tra:["Taiwan Railway (TRA) – místenky","https://tip.railway.gov.tw/tra-tip-web/tip?lang=EN_US"],
  thsr:["THSR – místenky","https://irs.thsrc.com.tw/IMINT?locale=en"],
  king:["Kuo-Kuang – jízdenky","https://kw-travel.com.tw/bus/help/guide/booking/"],
  ubus:["Ubus – rezervace","https://booking.ubus.com.tw/TKT/booking"],
  ho:["Ho-Hsin – rezervace","https://www.ebus.com.tw/OrderTickets"],
  highway:["Silniční úřad – dopravci a rezervace","https://www.thb.gov.tw/cp.aspx?n=312"],
  ibus:["iBus – jízdní řády","https://www.taiwanbus.tw/"],
  tourist:["Taiwan Tourist Shuttle – trasy","https://www.taiwantrip.com.tw/Frontend/Route/Select_P_en"],
  matsu:["Matsu – lodní rezervace","https://www.matsu-nsa.gov.tw/en-US/transport/ferry"],
  penghu:["Penghu – lodní rezervace","https://tnc-kao.com.tw/en/schedule/information/booking"],
  ferries:["Přístavní úřad – lodní dopravci","https://www.motcmpb.gov.tw/Article?nodeId=10182&siteId=2"]
};
function a(key){const [label,url]=links[key];return '<a target="_blank" rel="noopener noreferrer" href="'+safe(url)+'">'+safe(label)+'</a>'}
function keys(operator,type,route=""){const op=String(operator||"").toLowerCase(),r=String(route);if(type===2||type>=100&&type<200||type>=300&&type<400){if(/thsr|high.speed|高鐵/.test(op))return ["thsr"];if(/tra|railway|railroad|臺鐵|台鐵/.test(op))return ["tra"];return ["tra","thsr"]}if(type===0||type===1||type>=400&&type<500||type>=900&&type<1000)return [];if(type===4||type>=1000&&type<1100||type>=1200&&type<1300)return ["matsu","penghu","ferries"];if(/統聯|ubus|u.bus|united bus/.test(op))return ["ubus","ibus"];if(/國光|kuo.?kuang|king.?bus/.test(op))return ["king","ibus"];if(/和欣|ho.?hsin/.test(op))return ["ho","ibus"];if(/南投|nantou|員林|yuanlin/.test(op)||/^667[01]|^6739/.test(r))return ["tourist","ibus"];return ["highway","ibus"]}
function booking(operator,type,route){let list=keys(operator,type,route);return list.length?'<div style="margin-top:7px"><b>Jízdenky a rezervace:</b> '+list.map(a).join(' · ')+'<br><small>Jde o odkaz na dopravce, ne potvrzené volné místo ani uskutečněnou rezervaci.</small></div>':""}
window.TaiwanBooking={booking,links};
const catalog=document.getElementById("taiwanBookingSources");
if(catalog)catalog.innerHTML=["tra","thsr","king","ubus","ho","highway","tourist","matsu","penghu","ferries"].map(a).join(" · ")+'<p>Živé ceny, kapacitu a potvrzené rezervace zdroje neposkytují. Metro a běžné městské busy obvykle nemají místenky.</p><p><a href="https://ods.trc.com.tw/tra-ods-web/ods/download/dataResource/railway_schedule/JSON/list">TRA: zveřejněné denní jízdní řády</a> (další zdroj k ověření/importu).</p>';
})();
