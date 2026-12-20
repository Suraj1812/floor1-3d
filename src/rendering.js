/* Rendering utilities for the room. Scene coordinates are in feet. */
window.createRoomRendering = function (T, renderer, mobile) {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // Seamless value noise. Adjacent octaves share a small random lattice.
  const lattice = new Float32Array(256 * 256);
  let seed = 4123;
  for (let i=0; i<lattice.length; i++) {
    seed = (seed * 16807) % 2147483647;
    lattice[i] = 2 * seed / 2147483647 - 1;
  }
  function noise(u, v, width, height=width) {
    const x=u*width, y=v*height, i=Math.floor(x), j=Math.floor(y);
    const a=i & (width-1), b=(i+1) & (width-1);
    const c=(j & (height-1))*256, d=((j+1) & (height-1))*256;
    const dx=x-i, dy=y-j, s=dx*dx*(3-2*dx), t=dy*dy*(3-2*dy);
    return (lattice[a+c]*(1-s)+lattice[b+c]*s)*(1-t)+(lattice[a+d]*(1-s)+lattice[b+d]*s)*t;
  }
  function texture(kind, size=mobile?512:1024) {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(size,size);
    for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++){
      const u=x/size,v=y/size;
      const fine=lattice[((x + y*71) ^ (y*257+x*13)) & 65535];
      let r,g,b;
      if(kind==='wood'){
        // Flat-sawn grain, with gently wandering latewood lines and pores.
        const warp=noise(u,v,4,2)*.027+noise(u,v,16,4)*.003;
        const a=u+warp, bands=noise(a,v,16,2);
        const ring=a*45+bands*1.9+noise(a,v,32,8)*.18;
        const latewood=Math.pow(.5+.5*Math.sin(ring*6.2831853),9);
        const fibre=noise(a,v,256,16);
        const grain=12*bands+9*noise(a,v,64,4)+9*fibre-12*latewood+5*fine;
        const pore=fibre<-.53?Math.max(0,-fibre-.53)*56:0;
        r=183+grain-pore;g=137+grain*1.1-pore;b=90+grain*.88-pore;
      }else if(kind==='stone'){
        const a=u+.055*noise(u,v,4)+.014*noise(u,v,16)+.004*noise(u,v,64);
        const b1=v+.075*noise(a,v,8);
        const vein=Math.abs(noise(a,b1,4,8)+noise(a,v,64)*.052);
        const cloud=7*noise(u,v,4)+4*noise(a,b1,16)+3*noise(a,v,64)+1.8*fine;
        const value=cloud-11*Math.max(0,1-vein*26)-5*Math.max(0,1-vein*7);
        r=215+value;g=202+value;b=183+value;
      }else if(kind==='cloth'){
        const warp=(x%4<2?1:-1)*(y%4<2?1:-1);
        const value=fine*11+warp*10+noise(u,v,16,256)*9+noise(u,v,256,16)*7;
        r=201+value;g=198+value;b=187+value;
      }else{
        r=g=b=226+noise(u,v,8)*4+noise(u,v,64)*3+noise(u,v,256)*5+fine*10;
      }
      pixels.data[i++]=r;pixels.data[i++]=g;pixels.data[i++]=b;pixels.data[i++]=255;
    }
    ctx.putImageData(pixels,0,0);
    const map=new T.CanvasTexture(canvas);
    map.wrapS=map.wrapT=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;map.anisotropy=anisotropy;
    return map;
  }

  // Keep broad panels planar and give the bevels continuous normals. Reproject
  // each face onto the original box so thin edges don't stretch the grain.
  function boxGeometry(w,h,d,round){
    if(!round)return new T.BoxGeometry(w,h,d);
    const radius=Math.min(round,w*.49,h*.49,d*.49);
    const steps=radius>.025?5:3;
    const geometry=new T.BoxGeometry(1,1,1,steps,steps,steps);
    const {position,normal,uv}=geometry.attributes;
    const p=new T.Vector3(), inset=new T.Vector3(w,h,d).multiplyScalar(.5).addScalar(-radius);
    const dir=new T.Vector3();
    const edge=(a,k)=>Math.sign(a)*(k+radius*Math.max(0,Math.abs(a)*steps-.5)/(steps-.5));
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i);
      p.set(edge(p.x,inset.x),edge(p.y,inset.y),edge(p.z,inset.z));
      dir.set(Math.sign(p.x)*inset.x,Math.sign(p.y)*inset.y,Math.sign(p.z)*inset.z);
      dir.subVectors(p,dir).normalize();
      p.set(Math.sign(p.x)*inset.x,Math.sign(p.y)*inset.y,Math.sign(p.z)*inset.z).addScaledVector(dir,radius);
      const nx=normal.getX(i),ny=normal.getY(i),nz=normal.getZ(i);
      uv.setXY(i,.5+(nx?-nx*p.z/d:(nz||1)*p.x/w),.5+(ny?-ny*p.z/d:p.y/h));
      position.setXYZ(i,p.x,p.y,p.z);normal.setXYZ(i,dir.x,dir.y,dir.z);
    }
    return geometry;
  }

  // Group only immutable siblings. Parent transforms, picks, visibility and
  // material switches stay independent, including on the mirrored floor plan.
  function batch(model,dynamic){
    const parents=[];
    model.traverse(o=>{if(o.children.length>1)parents.push(o);});
    for(const parent of parents){
      const buckets=new Map();
      for(const o of parent.children){
        if((!o.isMesh&&!o.isLine)||o.isInstancedMesh||o.isReflector||o.children.length||o.name||!o.visible||
          o.userData.dynamic||dynamic.has(o)||Array.isArray(o.material)||o.material.transparent||
          o.geometry.morphAttributes.position||o.geometry.drawRange.count!==Infinity)continue;
        const attributes=Object.keys(o.geometry.attributes).sort();
        if(attributes.some(k=>!['position','normal','uv','color'].includes(k)))continue;
        const zone=parent===model||parent.name==='front-stairs-bathroom-balcony'?Math.floor((o.position.z+6)/8):0;
        const key=[zone,o.type,o.material.id,o.renderOrder,o.castShadow,o.receiveShadow,o.userData.interactId,o.userData.noPick,...attributes].join(':');
        if(!buckets.has(key))buckets.set(key,[]);
        buckets.get(key).push(o);
      }
      for(const group of buckets.values()){
        if(group.length<2)continue;
        const base=group[0],geometry=new T.BufferGeometry();
        const count=group.reduce((n,m)=>n+m.geometry.attributes.position.count,0);
        for(const [key,attr] of Object.entries(base.geometry.attributes)){
          geometry.setAttribute(key,new T.BufferAttribute(new Float32Array(count*attr.itemSize),attr.itemSize));
        }
        let offset=0;
        const indices=[];
        for(const o of group){
          o.updateMatrix();
          const g=o.geometry.clone().applyMatrix4(o.matrix);
          const n=g.attributes.position.count;
          for(const [key,a] of Object.entries(g.attributes)){
            const dst=geometry.attributes[key];
            if(a.normalized){
              for(let i=0;i<n;i++)dst.setXYZ(i+offset,a.getX(i),a.getY(i),a.getZ(i));
            }else dst.array.set(a.array,offset*a.itemSize);
          }
          if(o.isLine&&!o.isLineSegments){
            for(let i=1;i<n;i++)indices.push(offset+i-1,offset+i);
          }else if(g.index){
            for(const index of g.index.array)indices.push(offset+index);
          }else for(let i=0;i<n;i++)indices.push(offset+i);
          offset+=n;parent.remove(o);
        }
        geometry.setIndex(indices);
        const combined=base.isLine?new T.LineSegments(geometry,base.material):new T.Mesh(geometry,base.material);
        combined.castShadow=base.castShadow;combined.receiveShadow=base.receiveShadow;
        combined.renderOrder=base.renderOrder;combined.userData.interactId=base.userData.interactId;
        combined.userData.noPick=base.userData.noPick;
        parent.add(combined);
      }
    }
  }

  return {texture,boxGeometry,batch};
};
