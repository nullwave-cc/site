/* nullwave fm1 screens: the Dark / Light switch under the big FM-1 screen ([data-screens]). Starts on the page's
   own theme; picking one shows every screen in that theme. */
(()=>{document.querySelectorAll('[data-screens]').forEach(box=>{
  const btns=[...box.querySelectorAll('[data-theme]')],pics=[...box.querySelectorAll('[data-screen]')];
  function set(t){btns.forEach(b=>b.setAttribute('aria-pressed',b.dataset.theme===t));box.dataset.theme=t;
    pics.forEach(p=>{const n=p.dataset.screen,src=`/assets/screens/${n}-${t}.webp`;p.querySelectorAll('source').forEach(s=>s.srcset=src);p.querySelector('img').src=src})}
  btns.forEach(b=>b.addEventListener('click',()=>set(b.dataset.theme)));
  set(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')})})();
