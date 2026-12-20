/* One skinned resident for the eye-level camera, the observer and both mirrors.
   The source uses meters, the floor uses feet. */
window.createResident = async function (T, data, portrait, camera, scene, contactMap, remote) {
  const gltf=await new window.RoomGLTFLoader().parseAsync(data,'');
  const rig=gltf.scene, actor=new T.Group();
  actor.name='resident';
  const find=name=>rig.getObjectByName(name);
  const mesh=find('char1'),hips=find('Hips');
  const material=mesh.material;
  material.envMapIntensity=.28;
  material.side=T.FrontSide;
  mesh.receiveShadow=true;
  // Skinned meshes can move outside the bind-pose bounds, especially on the bed.
  mesh.frustumCulled=false;
  const headMask={value:0}, eyesClosed={value:0};
  let firstPerson=true;
  const face=portrait?new T.Texture(portrait):null;
  if(face){face.colorSpace=T.SRGBColorSpace;face.needsUpdate=true;}
  // Keep reference coordinates for the skin shader independent of tailoring
  // and bone motion. The scan is in meters with the arms in an A pose.
  const positions=mesh.geometry.attributes.position;
  const original=new T.BufferAttribute(new Float32Array(positions.count*3),3);
  const ramp=T.MathUtils.smoothstep;
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
    original.setXYZ(i,x,y,z);
    const ribcage=ramp(y,.96,1.32)*(1-ramp(y,1.39,1.475));
    const waist=ramp(y,.83,.99)*(1-ramp(y,1.03,1.26));
    const shirt=1-ramp(Math.abs(x),.172,.24);
    let width=1+shirt*(.067*ribcage-.035*waist);
    let depth=1-shirt*(.092*waist+.026*ribcage);
    let lift=0,sweep=0;
    if(y>1.45&&Math.abs(x)<.14){
      const jaw=ramp(y,1.46,1.525)*(1-ramp(y,1.56,1.64));
      const skull=ramp(y,1.46,1.56);
      const crown=ramp(y,1.674,1.755);
      const temple=ramp(Math.abs(x),.006,.068);
      width+=.014*skull+.089*jaw+.083*crown;
      // A swept, slightly asymmetric crown with fullness at the temples.
      // Keep the frontal ridge low and round, without a central peak.
      lift=crown*(.014*temple-.001+x*.121)-.057*skull*(y-1.565);
      sweep=.004*crown;
      depth-=.073*skull;
      positions.setXYZ(i,x*width+sweep,y+lift,z*depth+.025*crown*ramp(z,-.072,.054)-.009*ramp(z,.105,.132));
    }else positions.setXYZ(i,x*width,y,z*depth);
  }
  positions.needsUpdate=true;
  mesh.geometry.setAttribute('portraitPosition',original);
  // Keep the authored smooth normals across UV islands. Recomputing normals
  // per index here would light adjacent patches of the same cheek differently.
  mesh.geometry.computeBoundingBox();
  const bounds=mesh.geometry.boundingBox;
  // The relaxed stance bends the ankle slightly compared with the bind pose.
  const unit=(74/12)/(bounds.max.y-bounds.min.y-.011);
  const hipHeight=.038+unit*(hips.getWorldPosition(new T.Vector3()).y-bounds.min.y);
  const eyeHeight=.038+unit*(1.626-bounds.min.y);
  material.onBeforeCompile=shader=>{
    shader.uniforms.eyeView=headMask;
    shader.uniforms.sleeping=eyesClosed;
    if(face)shader.uniforms.portrait={value:face};
    shader.vertexShader='attribute vec3 portraitPosition;\nvarying vec3 rest;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n rest=portraitPosition;');
    shader.fragmentShader=`
      varying vec3 rest;
      uniform float eyeView, sleeping;
      ${face?'uniform sampler2D portrait;':''}
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      if(eyeView>.5 && rest.y>1.425 && abs(rest.x)<.19)discard;
      #include <map_fragment>
      // Charcoal jersey, preserving the baked knit and the shading of folds.
      float neutral=1.-smoothstep(.05,.17,diffuseColor.r-diffuseColor.b);
      float shirt=smoothstep(.81,.94,rest.y)*(1.-smoothstep(1.457,1.50,rest.y))*neutral;
      diffuseColor.rgb*=mix(vec3(1.),vec3(.187,.197,.23),shirt);
      // Continuous ribbing around the collar covers the scan's pale neckline.
      float neckLine=1.429+.038*pow(min(1.,abs(rest.x)*10.),1.55);
      float collar=smoothstep(neckLine-.026,neckLine-.009,rest.y)*
        (1.-smoothstep(neckLine-.002,neckLine,rest.y))*smoothstep(.01,.035,rest.z);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.018,.022),collar);
      // Reduce the scanned arm hair and mottling without flattening the folds
      // of the T-shirt or the knuckle detail of the hands.
      float arm=smoothstep(.225,.26,abs(rest.x))*(1.-smoothstep(1.24,1.3,rest.y));
      float forearm=arm*(1.-smoothstep(.43,.49,abs(rest.x)));
      float exposed=arm*(1.-neutral);
      vec3 warmSkin=vec3(.64,.315,.186);
      diffuseColor.rgb=mix(diffuseColor.rgb,warmSkin,exposed*(.25+.395*forearm));
      ${face?`
      if(rest.y>1.405 && abs(rest.x)<.13) {
        // Project from the undeformed head onto the source portrait. Keep the
        // original hair volume, ear contours and side silhouette around it.
        float x=rest.x+.002, y=rest.y;
        float py=496.-(y-1.63)*2640.-155.*x+max(1.55-y,0.)*463.;
        py+=max(0.,y-1.686)*544.;
        float px=556.+x*mix(2770.,2320.,smoothstep(1.635,1.71,y))+(1.63-y)*130.;
        px-=smoothstep(1.64,1.733,y)*19.;
        vec2 st=vec2(px,1426.-py)/vec2(1103.,1426.);
        vec3 skin=texture2D(portrait,st).rgb;
        float mask=smoothstep(-.026,.04,rest.z)*(1.-smoothstep(.071,.088,abs(x)));
        mask*=smoothstep(1.478,1.518,y)*(1.-smoothstep(1.75,1.781,y));
        // Reject the white backdrop only at the outer silhouette. The center
        // of the face includes real highlights on the brow, cheeks and nose.
        float perimeter=max(smoothstep(.068,.087,abs(x)),smoothstep(1.748,1.768,y));
        mask*=1.-perimeter*smoothstep(.64,.91,min(skin.b,min(skin.r,skin.g)));
        float side=smoothstep(.045,.082,abs(x));
        float hairline=1.709-.045*side-.145*(1.-smoothstep(-.10,.04,rest.z));
        float hair=smoothstep(hairline-.006,hairline+.015,y);
        // Keep the taper above the ears. Remove the scan's brown stubble.
        hair*=smoothstep(1.556,1.62+side*.027,y);
        float ear=smoothstep(.074,.087,abs(x))*(1.-smoothstep(1.642,1.663,y));
        hair*=1.-ear;
        float strands=sin(2800.*x+460.*sin(y*12.)+510.*rest.z);
        vec3 darkHair=vec3(.017,.013,.015)*(.86+.12*strands);
        vec3 sides=mix(diffuseColor.rgb,warmSkin,(1.-neutral)*.56*smoothstep(1.46,1.505,y)*(1.-smoothstep(1.64,1.675,y)));
        diffuseColor.rgb=mix(sides,darkHair,hair*.92);
        vec2 eye=vec2((abs(px-555.)-101.)/53.,(py-497.)/21.);
        float lid=sleeping*(1.-smoothstep(.68,1.12,length(eye)));
        vec3 eyelid=texture2D(portrait,st-vec2(0.,.022)).rgb;
        eyelid*=.98-.48*exp(-pow(abs(eye.y-.15+.19*eye.x*eye.x)*7.,2.));
        skin=mix(skin,eyelid,lid);
        diffuseColor.rgb=mix(diffuseColor.rgb,skin*vec3(.975,.952,.956),mask);
      }
      `:''}
    `).replace('#include <normal_fragment_maps>',`
      vec3 baseNormal=normal;
      #include <normal_fragment_maps>
      float soften=max(.73*forearm,smoothstep(1.46,1.515,rest.y)*.95);
      normal=normalize(mix(normal,baseNormal,soften));
    `).replace('#include <opaque_fragment>',`
      ${face?`
      // The reference already contains studio lighting. Reduce the second
      // layer of direct shadows at the center, retaining indirect room light.
      float frontal=smoothstep(.04,.09,rest.z)*smoothstep(1.494,1.525,rest.y)*
                    (1.-smoothstep(1.665,1.71,rest.y));
      vec3 skinFill=diffuseColor.rgb*min(vec3(1.),.57*irradiance*RECIPROCAL_PI+.23);
      outgoingLight=mix(outgoingLight,skinFill,.46*frontal);
      `:''}
      #include <opaque_fragment>
    `);
  };
  // Only remove the head in the main eye-level pass. A mirror uses a separate camera.
  const headCenter=new T.Vector3(),headBone=find('Head');
  mesh.onBeforeRender=(_renderer,_scene,view)=>{
    headMask.value=view===camera&&(firstPerson||camera.position.distanceToSquared(headCenter)<.49)?1:0;
  };
  const mixer=new T.AnimationMixer(rig);
  const cycle=mixer.clipAction(gltf.animations.find(c=>c.name==='walk'));
  const rest=new Map();
  rig.updateMatrixWorld(true);
  rig.traverse(b=>{
    if(b.isBone)rest.set(b,{q:b.quaternion.clone(),p:b.position.clone(),s:b.scale.clone()});
  });

  actor.add(rig);rig.scale.setScalar(unit);
  scene.add(actor);
  const shadow=new T.Mesh(new T.PlaneGeometry(2.5,1.65),new T.MeshBasicMaterial({
    map:contactMap,opacity:.83,transparent:true,depthWrite:false
  }));
  shadow.rotation.x=-Math.PI/2;shadow.renderOrder=2;scene.add(shadow);
  const control=remote.clone();
  scene.add(control);control.visible=false;
  const v=new T.Vector3(),w=new T.Vector3(),rot=new T.Quaternion();
  const parentRotation=new T.Quaternion(),target=new T.Vector3(),hipOrigin=new T.Vector3();
  const shift=new T.Vector3();
  const arms=['Left','Right'].map((prefix,i)=>({
    sign:i?-1:1, arm:find(prefix+'Arm'),forearm:find(prefix+'ForeArm'),hand:find(prefix+'Hand'),
    thigh:find(prefix+'UpLeg'),shin:find(prefix+'Leg'),foot:find(prefix+'Foot')
  }));
  // Aim each link in the actor's local frame, retaining the rig's bind twist.
  function aim(bone,end,x,y,z,weight){
    bone.updateWorldMatrix(true,false);
    end.updateWorldMatrix(false,false);
    v.setFromMatrixPosition(end.matrixWorld).sub(w.setFromMatrixPosition(bone.matrixWorld)).normalize();
    target.set(x,y,z).normalize().applyQuaternion(actor.quaternion);
    rot.setFromUnitVectors(v,target);
    const parent=bone.parent.getWorldQuaternion(parentRotation);
    rot.multiply(parent).premultiply(parent.invert()).multiply(bone.quaternion);
    bone.quaternion.slerp(rot,weight);
  }
  const actionPose=new Map();
  const rootMotion=new T.Vector3();
  let gaze=0;
  cycle.play();
  let time=0;
  function update(dt,state){
    const {pelvis,yaw,pitch,walk,sit,recline,lean,reach,tv,chair,still}=state;
    firstPerson=state.firstPerson;
    time+=dt;
    actor.position.copy(pelvis);
    actor.rotation.set(-recline*Math.PI/2,yaw,0,'YXZ');
    rig.position.set(0,0,0);
    // The action clip supplies the complete gait, including planted-foot roll,
    // hip sway, shoulder counter-rotation and wrist swing.
    if(walk>.001){
      mixer.update(dt*state.stride);
      rootMotion.set((hips.position.x-1.5)*.024,(hips.position.y-97.7)*.028,(hips.position.z-4.3)*.015);
      for(const [bone] of rest){
        if(!actionPose.has(bone))actionPose.set(bone,new T.Quaternion());
        actionPose.get(bone).copy(bone.quaternion);
      }
    }
    for(const [bone,b] of rest){bone.quaternion.copy(b.q);bone.position.copy(b.p);bone.scale.copy(b.s);}
    const breathe=still?0:Math.sin(time*1.66)*.016;
    const settle=still?0:Math.sin(time*.93)*.027*(1-walk)*(1-recline);
    gaze=T.MathUtils.damp(gaze,state.gaze||0,8,dt);
    hips.rotateZ(settle*.47);
    const folded=sit*(1-recline);
    find('Spine02').rotateX(lean-.075*folded+breathe);
    find('Spine01').rotateX(.55*lean+.008*Math.sin(still?0:time*1.66));
    find('neck').rotateX(-.59*pitch*(1-sit)+.058*folded+.32*recline-.45*lean+breathe*.5);
    find('neck').rotateY(gaze+settle*1.5);
    for(const limb of arms){
      const {sign,arm,forearm,hand,thigh,shin,foot}=limb;
      const raise=sign===-1?reach:0;
      const wrist=chair*folded;
      // As the knees flex the lower legs remain almost vertical. The hip moves
      // back over the seat while the torso pitches forward for balance.
      if(sit>.001){
        // Project the shin onto the floor normal and solve the remaining
        // vertical distance for the thigh. The hip's drop already includes
        // the sit blend, so only blend the first few frames out of standing.
        const slide=(1-sit)*Math.sin(Math.PI*sit);
        const tilt=.16*folded-.92*slide;
        const drop=(pelvis.y-.04)/unit-.244-.367/Math.hypot(1,tilt);
        const flex=Math.acos(T.MathUtils.clamp(drop/.38,-.72,.998));
        const lift=state.legLift||0;
        // Subtract the trunk rotation from the desired world-space leg angles.
        const thighAngle=T.MathUtils.lerp(flex,Math.PI/2,lift)+.19*Math.sin(lift*Math.PI)-recline*Math.PI/2;
        const shinAngle=T.MathUtils.lerp(Math.atan(tilt),Math.PI/2,lift)-recline*Math.PI/2;
        const weight=ramp(sit,0,.115);
        aim(thigh,shin,sign*(.12+.025*folded),-Math.cos(thighAngle),Math.sin(thighAngle),weight);
        aim(shin,foot,sign*.04,-Math.cos(shinAngle),Math.sin(shinAngle),weight);
        aim(foot,find(sign===1?'LeftToeBase':'RightToeBase'),sign*.12,
          Math.sin(lift*1.5-.89-recline*Math.PI/2),Math.cos(lift*1.5-.89-recline*Math.PI/2),weight);
      }
      const tapping=still?0:wrist*.016*Math.sin(time*8+sign);
      aim(arm,forearm,sign*(.075-.025*folded-.20*recline),-1,.038+folded*.25+wrist*.36+raise*1.36+.11*recline,1);
      aim(forearm,hand,sign*(.02-.26*folded+raise*.035-.208*recline),
        -.99+.76*folded+wrist*.29+tapping+raise*(tv?1.39:1.22),.14+folded*.98+raise*1.03-.018*recline,1);
    }
    if(folded>.001){
      for(const {hand,sign} of arms)hand.rotateY(1.23*sign*folded*(1-reach));
    }
    if(walk>.001)for(const [bone,q] of actionPose)bone.quaternion.slerp(q,walk);
    hips.updateWorldMatrix(true,false);
    hipOrigin.setFromMatrixPosition(hips.matrixWorld).sub(pelvis);
    rig.position.copy(hipOrigin).applyQuaternion(rot.copy(actor.quaternion).invert()).negate();
    rig.position.addScaledVector(rootMotion,walk);
    rig.position.y+=breathe*.22-.08*walk;
    actor.updateMatrixWorld(true);
    headCenter.setFromMatrixPosition(headBone.matrixWorld);
    headCenter.add(shift.set(0,.39,.29).applyQuaternion(actor.quaternion));
    const blink=still?0:1-T.MathUtils.smoothstep(Math.abs(time%4.77-3.58),.009,.091);
    eyesClosed.value=Math.max(blink,recline);
    shadow.visible=sit<.98;
    shadow.position.set(pelvis.x,state.floor+.048,pelvis.z);
    shadow.rotation.z=yaw;shadow.material.opacity=.9*(1-sit);
    control.visible=tv&&reach>.04;
    if(control.visible){
      arms[1].hand.getWorldPosition(control.position);
      control.position.add(shift.set(.025,.06,.22).applyQuaternion(actor.quaternion));
      control.rotation.set(.32*reach,yaw+Math.PI,0,'YXZ');
    }
  }
  return {update,actor,hipHeight,eyeHeight,dispose(){face?.dispose();mixer.stopAllAction();}};
};
