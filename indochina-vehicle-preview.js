(function(){
 const images={bus:["0% 0%","Dálkový autobus"],sleeperBus:["33.333333% 0%","Spací autobus"],nightBus:["66.666667% 0%","Noční autobus"],van:["100% 0%","Minibus / dodávka"],urban:["0% 50%","Městský autobus"],airport:["33.333333% 50%","Letištní autobus"],rail:["66.666667% 50%","Osobní vlak"],sleeperRail:["100% 50%","Lůžkový vůz"],metro:["0% 100%","Metro"],mixedBus:["33.333333% 100%","Autobus se sedadly / lůžky"],laosIntercity:["66.666667% 100%","Meziměstský vlak Laos–Čína"],laosRail:["100% 100%","Osobní vlak"]};
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 window.indochinaVehiclePreview=function(x,country){
   let key=x.mode;
   if(country==="laos"&&key==="rail") key=/laos\W*china\W*railway|LCR/i.test(x.operator||"")?"laosIntercity":"laosRail";
   const v=images[key];if(!v)return "";
   return '<div class="vehicle-preview"><div class="vehicle-photo" role="img" aria-label="'+esc("Ilustrační obrázek – "+v[1])+'" style="background-position:'+v[0]+'"></div><div class="vehicle-copy"><b>Odhad vzhledu vozidla</b><div class="sub">'+esc(v[1])+'<span class="vehicle-warning">Ilustrační obrázek vytvořený AI. Konkrétní model, barva ani vozidlo nejsou ověřeny.</span></div></div></div>';
 };
})();