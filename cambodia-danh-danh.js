/* Danh Danh Express / Danh Danh Bus: reconcile public operator and booking timetables.
   Publication 2026-12-19. No passenger, booking ID, ticket image or private data. */
(()=>{
"use strict";
const D=window.INDOCHINA_DATA;if(!D||!Array.isArray(D.services))return;
const PP="Phnom Penh",HC="Ho Chi Minh",SH="Sihanoukville",start="2026-12-18",end="2026-12-31";
const src=D.sourceCatalog||(D.sourceCatalog={});
Object.assign(src,{
 ddExpress:["12Go – Danh Danh Express, zveřejněné odjezdy","https://12go.asia/en/operator/danh-danh-express"],
 ddBus:["12Go – Danh Danh Bus, alternativní nabídky","https://12go.asia/en/operator/danh-danh-bus"],
 ddOfficial:["Danh Danh – jízdní řády dopravce","https://danhdanhexpress.com/danh-danh-expess-bus.html"],
 ddOfficialHcm:["Danh Danh – zveřejněné odjezdy z Ho Či Minova Města","https://danhdanhexpress.com/danh-danh-bus"],
 ddRoute:["Danh Danh – oficiální síť linek","https://danhdanhbus.com/"],
 ddPpBus:["12Go – Phnom Penh / Ho Chi Minh, jízdní řád","https://12go.asia/en/bus/phnom-penh-danh-danh/ho-chi-minh-danh-danh"],
 ddHcmBus:["12Go – Ho Chi Minh / Phnom Penh, jízdní řád","https://12go.asia/en/bus/ho-chi-minh-danh-danh/phnom-penh-danh-danh"],
 ddPpExpress:["12Go – Danh Danh Express, Phnom Penh / Ho Chi Minh","https://12go.asia/en/travel/phnom-penh/ho-chi-minh-city"],
 ddDec21:["Kambodžské autobusy – nabídky na 21.12.","https://cambodiabuses.co/routes/phnom-penh-to-ho-chi-minh-city/"],
 ddSh:["Danh Danh – přímé autobusy do Sihanoukville","https://danhdanhbus.com/tin-tuc/21575/ra-mat-chuyen-xe-moi-ho-chi-minh--sihanoukville-.html"]
});
const isDD=x=>/^danh\s*danh(?:\s+(?:express|bus))?$/i.test(String(x.operator||"").trim());
const k=(a,b,t)=>[a,b,t].join("|"),old=D.services.filter(isDD),retained=D.services.filter(x=>!isDD(x));
const stations={[PP]:"Danh Danh Express Bus pp · 285/287 Preah Sihanouk Blvd",[HC]:"Danh Danh Express bus · Ho Chi Minh City (přesná pobočka podle jízdenky)",[SH]:"Danh Danh Express Bus Sihanoukville · 32 Koh Puos Street"};
const rows=[
 // Current catalog and operator published times; same-time class / time conflicts kept as alternatives.
 [PP,HC,300,720,"VIP Bus","ddExpress","Seater – druhá nabídka uvádí 11:00"],
 [PP,HC,390,810,"Sleeper Bus","ddExpress","Druhý katalog uvádí příjezd 12:30"],
 [PP,HC,450,870,"VIP Bus","ddExpress","Druhý katalog uvádí příjezd 13:30"],
 [PP,HC,510,930,"Sleeper Bus","ddOfficial","Starší zveřejněný odjezd; aktuální dostupnost nepotvrzená, příjezd odhad",true],
 [PP,HC,570,990,"VIP Bus","ddPpExpress","Jiný katalog uvádí 15:30 a variantu Sleeper; na 21.12. ověřen VIP 16:30"],
 [PP,HC,630,990,"Seater","ddPpBus","Odjezd také v jízdním řádu dopravce"],
 [PP,HC,690,1110,"VIP Bus","ddExpress","Jiná nabídka uvádí Sleeper a příjezd 17:30"],
 [PP,HC,810,1230,"VIP Bus / Sleeper Bus","ddExpress","Varianty tříd při stejném odjezdu; počet samostatných vozů nepotvrzen. Jiný katalog 19:30"],
 [PP,HC,930,1350,"VIP Bus / Sleeper Bus","ddExpress","Varianty tříd; datovaná nabídka 21.12. uvádí 21:30 (Seater)"],
 [HC,PP,300,720,"Sleeper Bus / VIP Bus","ddExpress","Varianty tříd; druhý katalog uvádí 11:00"],
 [HC,PP,390,750,"Seater","ddHcmBus","Odjezd také v jízdním řádu dopravce"],
 [HC,PP,450,870,"VIP Bus","ddExpress","Jiný katalog uvádí příjezd 13:30"],
 [HC,PP,480,840,"Sleeper Bus","ddBus",""],
 [HC,PP,510,930,"VIP Bus","ddExpress","Druhý katalog uvádí příjezd 14:30"],
 [HC,PP,570,990,"VIP Bus","ddExpress","Druhý katalog uvádí příjezd 15:30"],
 [HC,PP,600,960,"Sleeper Bus / Seater","ddBus","Varianty tříd při stejném odjezdu"],
 [HC,PP,630,1050,"Sleeper Bus","ddExpress","Druhý katalog uvádí příjezd 16:30"],
 [HC,PP,690,1110,"VIP Bus","ddExpress","Druhý katalog uvádí příjezd 17:30"],
 [HC,PP,750,1110,"Seater","ddOfficialHcm","Starší zveřejněný odjezd; aktuální dostupnost nepotvrzená, příjezd odhad",true],
 [HC,PP,810,1230,"VIP Bus","ddExpress","Druhý katalog uvádí příjezd 19:30"],
 [HC,PP,930,1350,"Sleeper Bus / VIP Bus","ddExpress","Varianty tříd; druhý katalog uvádí 21:30"],
 [HC,SH,420,1140,"Sleeper Bus","ddBus","Trasa přes Phnom Penh; čas mezilehlé zastávky nezveřejněn"],
 [HC,SH,630,1350,"Sleeper Bus","ddBus","Trasa přes Phnom Penh; čas mezilehlé zastávky nezveřejněn"],
 [SH,HC,450,1170,"Sleeper Bus","ddBus","Trasa přes Phnom Penh; čas mezilehlé zastávky nezveřejněn"],
 [SH,HC,540,1260,"Sleeper Bus","ddBus","Alternativní čas v katalogu"],
 [SH,HC,570,1260,"Sleeper Bus (typ podle linky)","ddExpress","Odjezd uveden v aktuálním katalogu. Příjezd odhad 11 h 30 min podle dopravce",true],
 [SH,HC,690,1380,"Sleeper Bus","ddOfficial","Starší odjezd dopravce; aktuální dostupnost nepotvrzená, příjezd odhad",true]
];
const seen=new Set(),byKey=new Map();
for(const [a,b,t,arrival,cl,source,note,approx=false] of rows){
 if(!D.city[a]||!D.city[b])continue;
 const key=k(a,b,t);if(seen.has(key))continue;seen.add(key);
 const matches=old.filter(x=>x.calls?.[0]?.[0]===a&&x.calls?.at(-1)?.[0]===b&&x.calls[0][2]===t);
 const notes=["Odhad podle zveřejněných jízdních řádů; provoz a živé zpoždění nepotvrzeny. Stejný odjezd v různých nabídkách počítán jednou.",note].filter(Boolean);
 const extraSources=[...new Set(["ddRoute",...(a===HC&&b===SH?["ddSh"]:[]),...(source==="ddExpress"?["ddBus"]:[]),...matches.flatMap(x=>[x.src,...(x.extraSources||[])])].filter(s=>src[s]&&s!==source))];
 const offers=[];
 for(const x of matches)for(const o of (x.offers||[]))if(!offers.some(z=>z.date===o.date&&z.src===o.src&&z.end===o.end))offers.push({...o});
 const mode=cl.toLowerCase().startsWith("sleeper")&&!cl.includes("/")?"sleeperBus":"bus";
 const service={id:"DD-"+a+"-"+b+"-"+t,operator:"Danh Danh Express",mode,calls:[[a,t,t],[b,arrival,arrival]],src:source,quality:"pattern",from:start,to:end,cl,offers,notes,extraSources,international:true,pickup:stations[a],dropoff:stations[b],approxArrival:approx};
 // Exact date and route supplied by the timetable evidence; never embed identities or ticket data.
 if(a===PP&&b===HC&&t===570){
  service.offers=service.offers.filter(o=>o.date!=="2026-12-21");
  service.offers.push({date:"2026-12-21",src:"ddPpExpress",end:990,seatClass:"VIP Bus",serviceLabel:"VIP Bus – odjezd a příjezd potvrzené pro tento den",pickup:"Danh Danh Express Bus pp",dropoff:"Danh Danh Express bus"});
 }
 if(a===PP&&b===HC&&[690,930].includes(t)){
  const end=t===690?1110:1290;
  service.offers=service.offers.filter(o=>o.date!=="2026-12-21");
  service.offers.push({date:"2026-12-21",src:"ddDec21",end,seatClass:t===690?"VIP Bus":"Seater",pickup:t===690?"Danh Danh Express Bus pp":"Phnom Penh Danh Danh",dropoff:t===690?"Danh Danh Express bus":"Ho Chi Minh Danh Danh"});
 }
 retained.push(service);byKey.set(key,service);
}
// Don't remove any existing distinct Danh Danh route/departure not in the checked catalogue.
for(const x of old){const key=k(x.calls?.[0]?.[0],x.calls?.at(-1)?.[0],x.calls?.[0]?.[2]);if(!seen.has(key)){retained.push(x);seen.add(key)}}
D.services=retained;D.expectedTotal=retained.length;D.danhDanhUpdated={count:byKey.size,checked:"2026-12-19"};
})();
