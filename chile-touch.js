/* Explicit one-finger tap hit testing for iOS Safari / in-app WebKit.
 * Do not change mouse behavior, panning, pinch zoom or popup scrolling. */
(function(root){
  'use strict';
  function installChileTouch(map){
    const el=map.getContainer(); let start=null, last=null;
    function isPanel(target){return !!target?.closest?.('.leaflet-popup,.leaflet-tooltip,.leaflet-control,.panel,#info')}
    function pos(t){const r=el.getBoundingClientRect();return {x:t.clientX-r.left-el.clientLeft,y:t.clientY-r.top-el.clientTop}}
    function nearest(p){
      let best=null, score=Infinity;
      map.eachLayer(function(layer){
        if(!(layer instanceof L.CircleMarker)||layer.options.interactive===false) return;
        if(!layer.getPopup?.()&&!layer.listens?.('click'))return;
        const q=map.latLngToContainerPoint(layer.getLatLng());
        if(q.x<0||q.y<0||q.x>el.clientWidth||q.y>el.clientHeight)return;
        const dist=Math.hypot(q.x-p.x,q.y-p.y), radius=Math.max(21,(layer.getRadius?.()||6)+13);
        if(dist>radius)return;
        const z=Number(map.getPane(layer.options.pane)?.style.zIndex)||400;
        const cost=dist - ((z>=650)?0.35:0);
        if(cost<score){score=cost;best=layer;}
      });
      return best;
    }
    function begin(t,target){start=isPanel(target)?null:{x:t.clientX,y:t.clientY,at:Date.now(),id:t.identifier??t.pointerId}}
    function move(t){if(start&&Math.hypot(t.clientX-start.x,t.clientY-start.y)>12)start=null}
    function finish(t,e){
      const a=start;start=null;if(!a||isPanel(e.target)||(t.identifier??t.pointerId)!==a.id||Date.now()-a.at>700||Math.hypot(t.clientX-a.x,t.clientY-a.y)>12)return;
      const p=pos(t),marker=nearest(p);if(!marker)return;
      if(e.cancelable)e.preventDefault();
      last={x:t.clientX,y:t.clientY,at:Date.now()};
      // Let Leaflet finish its native gesture state before opening the detail.
      setTimeout(function(){
        if(!map.hasLayer(marker))return;
        if(marker.getPopup?.())marker.openPopup();
        else marker.fire('click',{latlng:marker.getLatLng(),containerPoint:L.point(p.x,p.y),originalEvent:e});
      },0);
    }
    el.addEventListener('touchstart',e=>{if(e.touches.length!==1){start=null;return}begin(e.touches[0],e.target)}, {capture:true, passive:true});
    el.addEventListener('touchmove',e=>{if(e.touches.length!==1)start=null;else move(e.touches[0])}, {capture:true, passive:true});
    el.addEventListener('touchcancel',()=>{start=null}, {capture:true, passive:true});
    el.addEventListener('touchend',e=>{if(!e.touches.length&&e.changedTouches.length===1)finish(e.changedTouches[0],e);else start=null}, {capture:true, passive:false});
    // Pointer-only touch browsers without TouchEvent support.
    if(!('TouchEvent' in root)){
      el.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&e.isPrimary)begin(e,e.target);else if(e.pointerType==='touch')start=null},true);
      el.addEventListener('pointermove',e=>{if(e.pointerType==='touch')move(e)},true);
      el.addEventListener('pointerup',e=>{if(e.pointerType==='touch')finish(e,e)},true);
      el.addEventListener('pointercancel',()=>{start=null},true);
    }
    // Some WebKit versions dispatch a compatibility click after touchend:
    // don't allow it to toggle the just-opened Leaflet popup closed.
    el.addEventListener('click',e=>{if(last&&Date.now()-last.at<650&&!isPanel(e.target)&&Math.hypot(e.clientX-last.x,e.clientY-last.y)<25){e.preventDefault();e.stopImmediatePropagation();last=null}},true);
  }
  root.installChileTouch=installChileTouch;
})(window);
