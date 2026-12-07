/* nullwave scrolly: a column of steps next to a sticky picture. The step that crosses the reading
   line becomes current, and its picture and rail dot follow. All step text stays in the page. */
(()=>{document.querySelectorAll('[data-scrolly]').forEach(box=>{
  const steps=[...box.querySelectorAll('.sc-step')],pics=[...box.querySelectorAll('.sc-phone>[data-step]')],
        dots=[...box.querySelectorAll('.sc-rail a')],media=box.querySelector('.sc-media'),narrow=matchMedia('(max-width:860px)');
  // reading line: middle of the window, or on narrow screens the middle of the space under the phone
  const line=()=>{if(!narrow.matches)return innerHeight*.5;const b=media.getBoundingClientRect().bottom;return b+(innerHeight-b)*.5};
  let cur=-1,ticking=false;
  function set(k){if(k===cur)return;cur=k;
    steps.forEach((s,j)=>s.classList.toggle('on',j===k));
    pics.forEach((p,j)=>p.classList.toggle('on',j===k));
    dots.forEach((d,j)=>j===k?d.setAttribute('aria-current','step'):d.removeAttribute('aria-current'))}
  function pick(){ticking=false;const l=line();let k=0;
    steps.forEach((s,j)=>{if(s.getBoundingClientRect().top<=l)k=j});set(k)}
  addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(pick)}},{passive:true});
  addEventListener('resize',pick);
  dots.forEach((d,j)=>d.addEventListener('click',e=>{e.preventDefault();
    const r=steps[j].getBoundingClientRect(),top=narrow.matches?media.getBoundingClientRect().bottom+4:innerHeight*.5-r.height/2;
    scrollTo({top:scrollY+r.top-top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}));
  pick()})})();
