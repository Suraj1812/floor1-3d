/* Rendering utilities for the room. Scene coordinates are in feet. */
window.createRoomRendering = function (T, renderer, mobile, surfaces) {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // Preserve the design palette. Sample the photographed grain at its native
  // resolution and use its luminance for color variation and surface relief.
  function texture(kind, size=mobile?512:1024) {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d');
    const source=surfaces[kind];
    if(kind==='stone'){
      // Nine distinct tiles from the scan, fitted to the model's 2 ft grid.
      const samples=[[23,1,322,205],[356,2,300,205],[670,2,351,205],
        [68,220,252,228],[335,220,362,228],[716,220,300,228],
        [5,463,314,228],[336,463,258,228],[613,463,312,228]];
      samples.forEach(([x,y,w,h],i)=>ctx.drawImage(source,x,y,w,h,Math.floor(i%3*size/3),Math.floor(i/3)*Math.floor(size/3),Math.ceil(size/3)+1,Math.ceil(size/3)+1));
    }else if(source)ctx.drawImage(source,0,0,size,size);
    const pixels=ctx.getImageData(0,0,size,size);
    const [r,g,b,contrast]=({wood:[183,137,90,.91],stone:[215,202,183,.77],plaster:[238,238,238,1.65],cloth:[201,198,187,1]})[kind];
    let mean=0,seed=149;
    const data=pixels.data;
    for(let i=1;i<data.length;i+=4)mean+=data[i];
    mean/=size*size;
    for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i+=4){
      seed=seed*16807%2147483647;
      const noise=seed/2147483647-.5;
      const grain=source?(data[i+1]-mean)*contrast+noise*5:
        noise*27+((x%4<2)===(y%4<2)?10:-10)+3*Math.sin(x*1.35);
      data[i]=r+grain;data[i+1]=g+grain;data[i+2]=b+grain;data[i+3]=255;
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
