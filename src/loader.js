/* Begin the media downloads together while the remaining deferred scripts parse. */
window.roomLoader = (() => {
  const panel=document.querySelector('.room-loading');
  const status=panel.querySelector('[data-status]'), progress=panel.querySelector('progress');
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
    progress.value=percent;
    // Yield to the browser so CPU-heavy work is split across paints.
    return new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
  }
  async function downloadVideo(){
    const response=await fetch('./assets/front-tv-nature.mp4',{signal:controller.signal});
    if(!response.ok)throw new Error('The TV video could not be downloaded.');
    return URL.createObjectURL(await response.blob());
  }
  const media=Promise.all([artwork.decode(),downloadVideo()])
    .then(([,videoURL])=>({artwork,videoURL}))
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
      setTimeout(()=>panel.remove(),480);
    }
  };
})();
