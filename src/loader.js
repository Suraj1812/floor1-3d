/* Begin the media downloads together while the remaining deferred scripts parse. */
window.roomLoader = (() => {
  const panel=document.querySelector('.room-loading');
  const status=panel.querySelector('[data-status]'), progress=panel.querySelector('.load-track');
  const retry=panel.querySelector('button');
  retry.onclick=()=>location.reload();
  const artwork=document.querySelector('.anime-reference-source');
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),45000);
  function fail(reason){
    status.textContent=reason;retry.hidden=false;progress.hidden=true;
    panel.querySelector('output').hidden=true;panel.classList.add('failed');
  }
  function step(percent,message){
    status.textContent=message;
    panel.querySelector('output').textContent=percent+'%';
    progress.setAttribute('aria-valuenow',percent);
    progress.firstElementChild.style.transform='scaleX('+(percent/100)+')';
    // Yield to the browser so CPU-heavy work is split across paints.
    return new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
  }
  async function downloadVideo(){
    const response=await fetch('./assets/front-tv-nature.mp4',{signal:controller.signal});
    if(!response.ok)throw new Error('The TV video could not be downloaded.');
    return URL.createObjectURL(await response.blob());
  }
  async function image(src){
    const img=new Image();img.src=src;await img.decode();return img;
  }
  async function downloadModel(){
    const response=await fetch('./assets/resident.glb',{signal:controller.signal});
    if(!response.ok)throw new Error('The character could not be downloaded.');
    return response.arrayBuffer();
  }
  const portraitPath=document.documentElement.dataset.portrait;
  const media=Promise.all([artwork.decode(),downloadVideo(),downloadModel(),
    image('./assets/wood_table_001.jpg'),image('./assets/marble_01.jpg'),image('./assets/beige_wall_001.jpg'),
    portraitPath?image(portraitPath):null])
    .then(([,videoURL,model,wood,stone,plaster,portrait])=>({artwork,videoURL,model,surfaces:{wood,stone,plaster},portrait}))
    .catch(error=>({error}))
    .finally(()=>clearTimeout(timeout));
  window.addEventListener('error',event=>{
    if(event.target instanceof HTMLScriptElement)fail('A room file failed to load. Check your connection and retry.');
  },true);
  return {
    step,media,fail,
    async reveal(){
      await step(100,'Ready');
      panel.classList.add('loaded');
      document.querySelector('#room-three-view').removeAttribute('inert');
      setTimeout(()=>panel.remove(),650);
    }
  };
})();
