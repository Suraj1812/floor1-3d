/* Broad window light, perimeter lighting and near-field occlusion for the whole floor.
   Build a compact occupancy volume once. Its mip levels describe how enclosed a
   point is at increasing distances, including objects outside the camera view. */
window.createRoomLighting = function (T, model, renderer, mobile, excluded) {
  const density=mobile?6:10;
  const width=16*density, height=12*density, depth=48*density;
  const useVolume=renderer.capabilities.isWebGL2 && renderer.getContext().getParameter(renderer.getContext().MAX_3D_TEXTURE_SIZE)>=depth;
  const levels={value:new T.Vector4(1,1,1,1)};
  let volume;
  if(useVolume){
    const grid=new Uint8Array(width*height*depth);
    const bounds=new T.Box3(), extents=new T.Vector3(), center=new T.Vector3();
    model.updateMatrixWorld(true);
    model.traverseVisible(o=>{
      if(!o.isMesh||o.material.transparent||o.userData.dynamic||o.isReflector||o.material.isMeshBasicMaterial)return;
      for(let p=o;p;p=p.parent)if(excluded.has(p))return;
      const geo=o.geometry;
      if(!geo.boundingBox)geo.computeBoundingBox();
      bounds.copy(geo.boundingBox).applyMatrix4(o.matrixWorld);
      bounds.getSize(extents);
      const {x,y,z}=extents;
      if(Math.min(x,y,z)<.026 || x*y*z<.008||x>16||z>40)return;
      bounds.getCenter(center);
      // Inset approximations of curved furnishings to avoid dark silhouettes.
      const soft=geo.type!=='BoxGeometry';
      const sx=x*density*.5,sy=y*density*.5,sz=z*density*.5;
      const cx=(center.x+8)*density-.5,cy=(center.y+1)*density-.5,cz=(center.z+8)*density-.5;
      const left=Math.max(0,Math.round(cx-sx+.25)),right=Math.min(width-1,Math.round(cx+sx-.25));
      const floor=Math.max(0,Math.round(cy-sy+.25)),top=Math.min(height-1,Math.round(cy+sy-.25));
      const back=Math.max(0,Math.round(cz-sz+.25)),front=Math.min(depth-1,Math.round(cz+sz-.25));
      for(let k=back;k<=front;k++)for(let j=floor;j<=top;j++){
        const row=width*(k*height+j);
        if(soft){
          const span=sx*Math.sqrt(Math.max(0,1-((j-cy)/sy)**4-((k-cz)/sz)**4));
          if(span>0)grid.fill(225,row+Math.max(left,Math.ceil(cx-span)),row+Math.min(right+1,Math.ceil(cx+span)));
        }else if(right>=left)grid.fill(255,row+left,row+right+1);
      }
    });
    volume=new T.Data3DTexture(grid,width,height,depth);
    volume.format=T.RedFormat;volume.type=T.UnsignedByteType;volume.generateMipmaps=true;
    volume.minFilter=T.LinearMipMapLinearFilter;volume.magFilter=T.LinearFilter;
    volume.unpackAlignment=1;volume.needsUpdate=true;
  }
  const uniforms=`
    varying vec3 roomPosition;
    uniform vec4 roomLight;
    ${useVolume?'uniform highp sampler3D occupancy;':''}
    float enclosure(vec3 p,vec3 n){
      ${useVolume?`
      vec3 coord=(p+vec3(8.,1.,8.))/vec3(16.,12.,48.);
      if(any(lessThan(coord,vec3(.001)))||any(greaterThan(coord,vec3(.999))))return 1.;
      vec3 stepDir=n/(vec3(16.,12.,48.)*${density.toFixed(1)});
      float a=textureLod(occupancy,coord+stepDir*1.85,1.0).r;
      float b=textureLod(occupancy,coord+stepDir*3.65,2.0).r;
      float c=textureLod(occupancy,coord+stepDir*7.3,3.0).r;
      float d=textureLod(occupancy,coord+stepDir*14.6,4.0).r;
      return exp(-max(0.,.76*a+.83*b+1.05*c+1.15*d-.068));
      `:'return 1.;'}
    }
    float windowLight(vec3 dir, vec3 n) {
      return max(0.,dot(normalize(dir),n)+.22)*34./(10.+dot(dir,dir));
    }
    vec3 bounce(vec3 p,vec3 n){
      vec3 light=vec3(0.);
      if(p.z<=6.2 && abs(p.x)<6.2 && p.z> -6.2){
        float sky=windowLight(vec3(2.85,5.05,6.6)-p,n);
        light+=mix(vec3(.05,.09,.17),vec3(1.25,1.45,1.77),roomLight.x)*sky*roomLight.y;
        float wall=6.-max(abs(p.x),abs(p.z));
        float edge=abs(wall-.43);
        float drop=abs(p.y-7.89);
        float strip=exp(-3.9*edge-6.*drop)*4.8+exp(-.8*edge-1.3*drop)*1.3;
        // Warm bounce from the recessed tray and the oak floor.
        light+=vec3(1.,.748,.49)*roomLight.z*(strip+.21+.17*n.y);
        light+=vec3(.14,.099,.067)*roomLight.x*(1.-n.y);
      }else if(p.z>=20.2 && p.z<32.4){
        float sky=windowLight(vec3(-2.,5.6,33.)-p,n);
        light+=mix(vec3(.05,.08,.15),vec3(1.6,1.78,2.),roomLight.x)*sky;
        light+=vec3(.27,.225,.17)*roomLight.w;
      }else if(p.z>=6.2 && p.z<20.2){
        light+=vec3(.8,.93,1.1)*windowLight(vec3(-1.,11.,11.)-p,n)*roomLight.x;
      }
      return light;
    }
  `;
  function apply(material){
    if(!material.isMeshStandardMaterial)return;
    material.customProgramCacheKey=()=>useVolume?'room-volume':'room-bounce';
    material.onBeforeCompile=shader=>{
      shader.uniforms.roomLight=levels;
      if(useVolume)shader.uniforms.occupancy={value:volume};
      shader.vertexShader='varying vec3 roomPosition;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        roomPosition=(modelMatrix * vec4(transformed,1.)).xyz;
      `);
      shader.fragmentShader=uniforms+shader.fragmentShader.replace('#include <lights_fragment_maps>',`
        vec3 roomNormal=inverseTransformDirection(normal,viewMatrix);
        irradiance+=bounce(roomPosition,roomNormal);
        #include <lights_fragment_maps>
      `).replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        float visibility=enclosure(roomPosition,roomNormal);
        reflectedLight.indirectDiffuse*=visibility;
        reflectedLight.indirectSpecular*=mix(.32,1.,visibility);
        reflectedLight.directDiffuse*=mix(.36,1.,visibility);
      `);
    };
  }
  const materials=new Set();
  model.traverse(o=>{if(o.material)materials.add(o.material);});
  materials.forEach(apply);
  return {apply, update(day, window, cove, front){levels.value.set(day,window,cove,front);}, dispose(){volume?.dispose();}};
};
