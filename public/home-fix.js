/* منع الزوم + زر العودة للرئيسية — يُحمَّل في كل الألعاب */
(function(){
 if(window.__homeFix)return;window.__homeFix=1;
 /* ---- منع التكبير ---- */
 try{var m=document.querySelector('meta[name=viewport]');
  if(m){m.setAttribute('content',m.getAttribute('content').replace(/,?\s*(maximum-scale|minimum-scale|user-scalable)\s*=\s*[^,]*/g,'')+',maximum-scale=1,minimum-scale=1,user-scalable=no')}}catch(e){}
 ['gesturestart','gesturechange','gestureend'].forEach(function(n){document.addEventListener(n,function(e){e.preventDefault()},{passive:false})});
 document.addEventListener('touchmove',function(e){if(e.touches&&e.touches.length>1&&e.scale!==undefined&&e.scale!==1)e.preventDefault()},{passive:false});
 document.addEventListener('wheel',function(e){if(e.ctrlKey)e.preventDefault()},{passive:false});
 var css=document.createElement('style');
 css.textContent='*{touch-action:manipulation;-webkit-touch-callout:none}html{-webkit-text-size-adjust:100%;text-size-adjust:100%}'+
 '#__hm{position:fixed;z-index:2147483000;width:30px;height:58px;display:flex;align-items:center;justify-content:center;border:2px solid #ffffffa8;background:#0e1b3dcc;color:#fff;cursor:pointer;padding:0;opacity:.78;touch-action:none;-webkit-tap-highlight-color:transparent;backdrop-filter:blur(4px);font:inherit}'+
 '#__hm.l{left:0;border-left:0;border-radius:0 16px 16px 0;padding-left:calc(env(safe-area-inset-left,0px)*.6)}#__hm.r{right:0;border-right:0;border-radius:16px 0 0 16px}'+
 '#__hm:active,#__hm.dg{opacity:1;background:#ff8a1fdd}#__hm svg{width:20px;height:20px;pointer-events:none}'+
 '#__hd{position:fixed;inset:0;z-index:2147483001;display:none;align-items:center;justify-content:center;background:#050a1ccc;direction:rtl;font-family:Cairo,Tahoma,system-ui,sans-serif}#__hd.on{display:flex}'+
 '#__hd div{background:#16224d;color:#fff;border:2px solid #ffffff55;border-radius:22px;padding:20px 24px;text-align:center;max-width:86vw;box-shadow:0 20px 60px #000a}'+
 '#__hd b{display:block;font-size:19px;font-weight:900;margin-bottom:14px}#__hd button{font:inherit;font-weight:900;font-size:17px;border:0;border-radius:14px;padding:10px 26px;margin:0 6px;cursor:pointer}'+
 '#__hd .y{background:linear-gradient(#ffd23f,#ff8a1f);color:#1c1204}#__hd .n{background:#3a4a85;color:#fff}';
 (document.head||document.documentElement).appendChild(css);
 function init(){
  if(document.getElementById('__hm'))return;
  var b=document.createElement('button');b.id='__hm';b.type='button';b.setAttribute('aria-label','العودة للصفحة الرئيسية');
  b.innerHTML='<svg viewBox="0 0 24 24" fill="#fff"><path d="M12 3 2 12h3v8h5v-5h4v5h5v-8h3z"/></svg>';
  var pos={side:'l',y:.36};try{var sv=JSON.parse(localStorage.getItem('__hm')||'null');if(sv&&sv.y>=0&&sv.y<=1)pos=sv}catch(e){}
  function ap(){b.className=pos.side;var h=innerHeight-58-16;b.style.top=Math.round(8+Math.max(0,Math.min(1,pos.y))*h)+'px'}
  ap();addEventListener('resize',ap);
  var d=document.createElement('div');d.id='__hd';d.innerHTML='<div><b>العودة إلى الصفحة الرئيسية؟</b><button class="y">نعم</button><button class="n">لا، أكمل</button></div>';
  document.body.appendChild(b);document.body.appendChild(d);
    var oT=0;d.onclick=function(e){if(Date.now()-oT<500)return;if(e.target===d)d.classList.remove('on')};d.querySelector('.n').onclick=function(){if(Date.now()-oT<500)return;d.classList.remove('on')};
  d.querySelector('.y').onclick=function(){if(Date.now()-oT<500)return;location.href='index.html'};
  /* سحب الزر لتغيير مكانه + نقرة لفتح التأكيد */
  var st=null;
  b.addEventListener('pointerdown',function(e){e.stopPropagation();st={x:e.clientX,y:e.clientY,t:Date.now(),mv:false};try{b.setPointerCapture(e.pointerId)}catch(_){}});
  b.addEventListener('pointermove',function(e){if(!st)return;if(!st.mv&&Math.hypot(e.clientX-st.x,e.clientY-st.y)>8){st.mv=true;b.classList.add('dg')}
   if(st.mv){pos.side=e.clientX<innerWidth/2?'l':'r';pos.y=(e.clientY-8-29)/(innerHeight-58-16);ap()}});
  function end(e){if(!st)return;var s=st;st=null;b.classList.remove('dg');if(s.mv){try{localStorage.setItem('__hm',JSON.stringify(pos))}catch(_){}}else{oT=Date.now();d.classList.add('on')}}
  b.addEventListener('pointerup',end);b.addEventListener('pointercancel',function(){st=null;b.classList.remove('dg')});
  ['touchstart','mousedown','click','touchend'].forEach(function(n){b.addEventListener(n,function(e){e.stopPropagation()})});
 }
 if(document.body)init();else document.addEventListener('DOMContentLoaded',init);
})();
