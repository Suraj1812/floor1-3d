/* One skinned resident for the eye-level camera, the observer and both mirrors.
   The source uses meters, the floor uses feet. */
window.createResident = async function (T, data, camera, scene, contactMap, remote) {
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
  mesh.geometry.setAttribute('bindPosition',original);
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
    shader.vertexShader='attribute vec3 bindPosition;\nvarying vec3 rest;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n rest=bindPosition;');
    shader.fragmentShader=`
      varying vec3 rest;
      uniform float eyeView, sleeping;
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      if(eyeView>.5 && rest.y>1.425 && abs(rest.x)<.19)discard;
      #include <map_fragment>
      // Charcoal jersey, preserving the baked knit and the shading of folds.
      float neutral=1.-smoothstep(.05,.17,diffuseColor.r-diffuseColor.b);
      float shirt=smoothstep(.81,.94,rest.y)*(1.-smoothstep(1.457,1.50,rest.y))*neutral;
      diffuseColor.rgb*=mix(vec3(1.),vec3(.187,.197,.23),shirt);
      // Continuous ribbing around the collar covers the scan's pale neckline.
      float neckLine=1.447+.028*pow(min(1.,abs(rest.x)*11.),2.);
      float collar=smoothstep(neckLine-.052,neckLine-.036,rest.y)*
        (1.-smoothstep(neckLine-.002,neckLine,rest.y))*smoothstep(-.017,.012,rest.z)*(1.-smoothstep(.077,.105,abs(rest.x)));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.018,.022),collar);
      // Reduce the scanned arm hair and mottling without flattening the folds
      // of the T-shirt or the knuckle detail of the hands.
      float arm=smoothstep(.225,.26,abs(rest.x))*(1.-smoothstep(1.24,1.3,rest.y));
      float forearm=arm*(1.-smoothstep(.43,.49,abs(rest.x)));
      float exposed=arm*(1.-neutral);
      vec3 warmSkin=vec3(.64,.315,.186);
      diffuseColor.rgb=mix(diffuseColor.rgb,warmSkin,exposed*(.25+.395*forearm));
      if(sleeping>.001 && rest.z>.073) {
        // Roll the lids down for a blink or when the head is on the pillow.
        vec2 eye=vec2((abs(rest.x)-.033)/.017,(rest.y-1.63)/.0065);
        float lid=sleeping*(1.-smoothstep(.6,1.23,length(eye)));
        float lash=exp(-pow(abs(eye.y+.27-.28*eye.x*eye.x)*5.,2.));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.35,.125,.069)*(.95-.68*lash),lid);
      }
    `).replace('#include <normal_fragment_maps>',`
      vec3 baseNormal=normal;
      #include <normal_fragment_maps>
      float soften=max(.73*forearm,smoothstep(1.46,1.515,rest.y)*.95);
      normal=normalize(mix(normal,baseNormal,soften));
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
  const footprints=Array.from({length:2},()=>{
    const patch=new T.Mesh(new T.PlaneGeometry(.95,1.58),shadow.material.clone());
    patch.rotation.x=-Math.PI/2;patch.renderOrder=3;scene.add(patch);
    return patch;
  });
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
  const shoulder=new T.Vector3(),goal=new T.Vector3(),elbow=new T.Vector3(),pole=new T.Vector3();
  // Two-bone inverse kinematics for the right hand on the backrest. Use the
  // measured upper arm and forearm lengths so the elbow cannot hyperextend.
  function reachFor(point,weight){
    const {arm,forearm,hand}=arms[1];
    const inverse=rot.copy(actor.quaternion).invert();
    arm.getWorldPosition(shoulder);
    const upper=forearm.getWorldPosition(elbow).distanceTo(shoulder);
    const lower=hand.getWorldPosition(goal).distanceTo(elbow);
    goal.copy(point).sub(shoulder).applyQuaternion(inverse);
    const length=T.MathUtils.clamp(goal.length(),Math.abs(upper-lower)+.01,upper+lower-.005);
    goal.normalize();
    const offset=(length*length+upper*upper-lower*lower)/(2*length);
    pole.set(-.6,-1,-.32);
    pole.addScaledVector(goal,-pole.dot(goal)).normalize();
    elbow.copy(goal).multiplyScalar(offset).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-offset*offset)));
    goal.multiplyScalar(length).sub(elbow);
    aim(arm,forearm,elbow.x,elbow.y,elbow.z,weight);
    aim(forearm,hand,goal.x,goal.y,goal.z,weight);
    hand.rotateY(-weight*1.22);
    arm.updateWorldMatrix(true,true);
  }
  const actionPose=new Map();
  const rootMotion=new T.Vector3();
  const spineBase=find('Spine02'),spineMid=find('Spine01'),neck=find('neck');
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
    spineBase.rotateX(lean-.075*folded+breathe);
    spineMid.rotateX(.55*lean+.008*Math.sin(still?0:time*1.66));
    neck.rotateX(-.59*pitch*(1-sit)+.058*folded+.32*recline-.45*lean+breathe*.5);
    neck.rotateY(gaze+settle*1.5);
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
        const thighAngle=T.MathUtils.lerp(flex,Math.PI/2,lift)+.19*Math.sin(lift*Math.PI)
          +.21*lift*(1-recline)-recline*Math.PI/2;
        const shinAngle=T.MathUtils.lerp(Math.atan(tilt),Math.PI/2,lift)-recline*Math.PI/2;
        const weight=ramp(sit,0,.115);
        aim(thigh,shin,sign*(.12+.025*folded),-Math.cos(thighAngle),Math.sin(thighAngle),weight);
        aim(shin,foot,sign*.04,-Math.cos(shinAngle),Math.sin(shinAngle),weight);
        aim(foot,find(sign===1?'LeftToeBase':'RightToeBase'),sign*.12,
          Math.sin(lift*1.5-.89-recline*Math.PI/2),Math.cos(lift*1.5-.89-recline*Math.PI/2),weight);
      }
      const tapping=still?0:wrist*.016*Math.sin(time*8+sign);
      aim(arm,forearm,sign*(.075-.025*folded-.103*recline),-1,.038+folded*.25+wrist*.36+raise*1.36+.11*recline,1);
      aim(forearm,hand,sign*(.02-.26*folded+raise*.035-.208*recline),
        -.99+.76*folded+wrist*.29+tapping+raise*(tv?1.39:1.22),.14+folded*.98+raise*1.03+.276*recline,1);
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
    if(state.grip>.001)reachFor(state.gripPoint,state.grip);
    headCenter.setFromMatrixPosition(headBone.matrixWorld);
    headCenter.add(shift.set(0,.39,.29).applyQuaternion(actor.quaternion));
    const blink=still?0:1-T.MathUtils.smoothstep(Math.abs(time%4.77-3.58),.009,.091);
    eyesClosed.value=Math.max(blink,recline);
    shadow.visible=sit<.98;
    shadow.position.set(pelvis.x,state.floor+.048,pelvis.z);
    shadow.rotation.z=yaw;shadow.material.opacity=.9*(1-sit);
    for(let i=0;i<2;i++){
      const patch=footprints[i];
      arms[i].foot.getWorldPosition(patch.position);
      const contact=1-ramp(patch.position.y-state.floor,.6,1.09);
      patch.visible=contact>0;
      patch.material.opacity=.85*contact;
      patch.position.x+=.18*Math.sin(yaw);patch.position.z+=.18*Math.cos(yaw);
      patch.position.y=state.floor+.052;patch.rotation.z=yaw;
    }
    control.visible=tv&&reach>.04;
    remote.visible=!control.visible||pelvis.z>6.15;
    if(control.visible){
      arms[1].hand.getWorldPosition(control.position);
      control.position.add(shift.set(.025,.06,.22).applyQuaternion(actor.quaternion));
      control.rotation.set(.32*reach,yaw+Math.PI,0,'YXZ');
    }
  }
  return {update,actor,hipHeight,eyeHeight,dispose(){mixer.stopAllAction();}};
};
