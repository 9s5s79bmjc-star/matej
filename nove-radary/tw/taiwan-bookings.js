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
  kamalan:["Kamalan – rezervace","https://web.kamalan.com.tw/weborder#/term"],
  nantou:["Nantou Bus – informace k rezervacím vybraných linek","https://www.ntbus.com.tw/callus.html"],
  drt:["Taipei DRT – objednávkový autobus (vyžaduje účet)","https://www.taipeidrts.org.tw/home/index"],
  highway:["Silniční úřad – dopravci a rezervace","https://www.thb.gov.tw/cp.aspx?n=312"],
  ibus:["iBus – jízdní řády","https://www.taiwanbus.tw/"],
  tourist:["Taiwan Tourist Shuttle – trasy","https://www.taiwantrip.com.tw/Frontend/Route/Select_P_en"],
  matsu:["Matsu – lodní rezervace","https://www.matsuebs.com/"],
  eastferry:["Green / Orchid Island – lodní dopravci","https://www.eastcoast-nsa.gov.tw/en/service/ferry/"],
  fanli:["Fanli / Triumph – lodní rezervace","https://www.farnlin.com.tw/"],
  liuqiu:["Tungliu – lodní jízdenky","https://www.tungliuen.com/"],
  taifu:["Tai Fu – lodní jízdenky","https://tfship.com.tw/taifu/internet_ticket.aspx"],
  bluewhite:["Blue & White – lodní jízdenky","https://t.bwship.tw/booking"],
  kinmen:["Kinmen – lodní doprava a rezervace","https://lieyu.kinmen.gov.tw/travel_en/cp.aspx?Create=1&n=B241DD85FF6A66F2"],
  penghu:["Penghu – lodní rezervace","https://tnc-kao.com.tw/en/schedule/information/booking"],
  ferries:["Přístavní úřad – lodní dopravci","https://www.motcmpb.gov.tw/Article?nodeId=10182&siteId=2"]
};
function a(key){const [label,url]=links[key];return '<a target="_blank" rel="noopener noreferrer" href="'+safe(url)+'">'+safe(label)+'</a>'}
function keys(operator,type,route=""){const op=String(operator||"").toLowerCase(),r=String(route??"");type=Number(type);if(/預約公車|on.demand|demand.responsive|\bdrt[s]?\b/i.test(op+" "+r))return ["drt"];if(type===2||type>=100&&type<200||type>=300&&type<400){if(/thsr|high.speed|高鐵/.test(op))return ["thsr"];if(/tra|railway|railroad|臺鐵|台鐵/.test(op))return ["tra"];return ["tra","thsr"]}if(type===0||type===1||type>=400&&type<500||type>=900&&type<1000)return [];if(type===4||type>=1000&&type<1100||type>=1200&&type<1300){let s=op+" "+r.toLowerCase();if(/matsu|taima|馬祖|東引|南竿/.test(s))return ["matsu"];if(/penghu|magong|澎湖|馬公/.test(s))return ["penghu"];if(/fanli|triumph|凱旋|帆利/.test(s))return ["fanli"];if(/green island|orchid island|綠島|蘭嶼/.test(s))return ["eastferry"];if(/泰富|tai.?fu/.test(s))return ["taifu"];if(/藍白|blue.?white/.test(s))return ["bluewhite"];if(/liu.?qiu|tung.?liu|小琉球|東琉/.test(s))return ["liuqiu"];if(/kinmen|金門|廈門/.test(s))return ["kinmen"];return ["ferries","eastferry","matsu","penghu","liuqiu","kinmen"]}if(/葛瑪蘭|噶瑪蘭|kamalan|kama.?lan/.test(op))return ["kamalan","ibus"];if(/統聯|ubus|u.bus|united bus/.test(op))return ["ubus","ibus"];if(/國光|kuo.?kuang|king.?bus/.test(op))return ["king","ibus"];if(/和欣|ho.?hsin/.test(op))return ["ho","ibus"];if(/南投|nantou/.test(op))return ["nantou","tourist","ibus"];if(/員林|yuanlin/.test(op)||/^667[01]|^6739/.test(r))return ["tourist","ibus"];return ["highway","ibus"]}
function booking(operator,type,route){let list=keys(operator,type,route);return list.length?'<div style="margin-top:7px"><b>Jízdenky / informace k rezervaci:</b> '+list.map(a).join(' · ')+'<br><small>Odkaz na dopravce či jízdní řád; dostupnost konkrétního spoje, volné místo ani rezervace nejsou ověřeny.</small></div>':""}
window.TaiwanBooking={booking,links};
const catalog=document.getElementById("taiwanBookingSources");
if(catalog)catalog.innerHTML=["tra","thsr","king","ubus","ho","kamalan","nantou","drt","highway","tourist","matsu","penghu","eastferry","fanli","liuqiu","taifu","bluewhite","kinmen","ferries"].map(a).join(" · ")+'<p>Živé ceny, kapacitu a potvrzené rezervace zdroje neposkytují. Metro a běžné městské busy obvykle nemají místenky.</p><p><a href="https://ods.trc.com.tw/tra-ods-web/ods/download/dataResource/railway_schedule/JSON/list">TRA: zveřejněné denní jízdní řády</a> (další zdroj k ověření/importu).</p>';
})();
