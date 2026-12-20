/* Additional first-floor spaces. The original back-room geometry stays in app.js. */
window.buildFloorExtension = function (T, model, {box,cylinder,sphere,tube,mat,plaster,oak,cream,metal,glass,tile,chrome,createMirror,videoURL,softPad}) {
  const extension = new T.Group(); extension.name='front-stairs-bathroom-balcony'; model.add(extension);
  // Front-up plan: the service block is on the sketch's right side.
  extension.scale.x=-1;
  const roofs=new T.Group(), envelope=new T.Group(),lowWalls=new T.Group(); extension.add(roofs,envelope,lowWalls);
  const stone=mat('#c9c2b4'), sage=mat('#a5a78e'), dark=mat('#303936'), white=mat('#f5f3ee',.22), grout=mat('#ab9e8a');
  // All scales below are feet. Reuse the room maps, keeping material changes local.
  let seed=9127;const random=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
  const mobile=window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
  function surface(fabric){
    const size=256, c=document.createElement('canvas');c.width=c.height=size;
    const q=c.getContext('2d'),pixels=q.createImageData(size,size),data=pixels.data;
    // A fine two-over-two weave and mixed mineral grains. Avoid thousands of canvas draws.
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const i=4*(x+y*size);
      const fleck=random(),v=fabric?
        231+9*((x+y)%4<2?1:-1)+(x%2-y%2)*6+fleck*14:
        122+Math.sin(x*.098+y*.049)*4+(fleck<.065?-58:fleck>.92?66:(fleck-.5)*44);
      data[i]=v;data[i+1]=v-1;data[i+2]=v-(fabric?2:6);data[i+3]=255;
    }
    q.putImageData(pixels,0,0);
    const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;return t;
  }
  const floorMap=tile.map.clone(),graniteMap=surface(false),weave=surface(true);
  plaster=plaster.clone();plaster.color.set('#eee9dd');
  floorMap.repeat.set(1,1);
  tile=tile.clone();tile.map=floorMap;tile.bumpMap=floorMap;tile.roughness=.39;
  sage.map=weave;sage.bumpMap=weave;sage.bumpScale=.006;sage.roughness=.94;
  stone.map=graniteMap;stone.bumpMap=graniteMap;stone.bumpScale=.003;stone.roughness=.45;
  const upholstery=sage.clone();upholstery.color.set('#d4c6af');
  const teak=oak.clone();teak.color.set('#c0a887');teak.roughness=.44;
  const granite=stone.clone();granite.color.set('#8e918a');granite.roughness=.32;
  const warmLight=new T.MeshStandardMaterial({color:'#fff4d5',emissive:'#ffdfaa',emissiveIntensity:1.2,roughness:.45});
  const up=new T.Vector3(0,1,0);
  // Straight pipe, including tapered legs and thin balusters at a modest segment count.
  function rod(a,b,r,m,parent=extension,endRadius=r){
    const start=new T.Vector3(...a),delta=new T.Vector3(...b).sub(start);
    const mesh=new T.Mesh(new T.CylinderGeometry(endRadius,r,delta.length(),10),m);
    mesh.position.copy(start).addScaledVector(delta,.5);
    mesh.quaternion.setFromUnitVectors(up,delta.normalize());
    mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  // Closed and hollow turned shapes share a radius/height cross section.
  function turn(profile,x,y,z,m,parent=extension,depth=1){
    const g=new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),32);
    const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);mesh.scale.z=depth;
    mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  const barriers=[];
  function wall(w,d,x,z,parent=envelope,height=8.8,y=height/2){
    box(w,height,d,x,y,z,plaster,parent);
    box(w,.6,d,x,.3,z,plaster,lowWalls);
    if(height>6) barriers.push({x,z,w,d});
    box(w+.035,.22,d+.035,x,.135,z,cream,parent);
  }
  // 14 ft circulation/service zone, 12 ft front room, 4 ft balcony.
  // Actual open shaft: the descending ground-floor flight must not be covered by a slab.
  function floorSlab(w,h,start,end,y,m){
    const half=w/2;
    // One UV grid across the stair cutout keeps veins and tile joints aligned.
    function section(width,depth,x,z){
      const slab=box(width,h,depth,x,y,z,m,extension);
      const {position,uv,normal}=slab.geometry.attributes;
      for(let i=0;i<uv.count;i++)if(normal.getY(i)>.9){
        uv.setXY(i,(position.getX(i)+x+6)/6,(6.2-position.getZ(i)-z)/6);
      }
    }
    section(w,8.4-start,0,(start+8.4)/2);
    section(w,end-13.5,0,(13.5+end)/2);
    section(half+2.55,5.1,(2.55-half)/2,10.95);
    section(half-5.75,5.1,(5.75+half)/2,10.95);
  }
  floorSlab(12.5,.35,6.1,36.3,-.22,stone);
  floorSlab(12,.1,6.2,32.2,-.025,tile);
  for(let z=6.2;z<32.3;z+=2){
    if(z>8.4&&z<13.5){box(8.55,.004,.012,-1.725,.032,z,grout,extension);box(.25,.004,.012,5.875,.032,z,grout,extension);}
    else box(12,.004,.012,0,.032,z,grout,extension);
  }
  for(let x=-6;x<=6;x+=2){
    if(x>2.55&&x<5.75){box(.012,.004,2.2,x,.032,7.3,grout,extension);box(.012,.004,18.7,x,.032,22.85,grout,extension);}
    else box(.012,.004,26,x,.032,19.2,grout,extension);
  }
  wall(.4,26.2,-6.1,19.2);wall(.4,26.2,6.1,19.2);
  // Same exposed gatar-patiya construction throughout, with an opening above the stairs.
  const beamMat=mat('#34393c',.51),patiyaMat=plaster.clone();patiyaMat.color.set('#c7c1b3');patiyaMat.roughness=.97;patiyaMat.bumpScale=.012;
  beamMat.metalness=.42;
  function exposedCeiling(w,d,x,z,y=8.9){
    box(w,.12,d,x,y+.04,z,stone,roofs);
    const nx=Math.ceil(w/1.5),nz=Math.ceil(d/1.5),tw=w/nx,td=d/nz;
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++)box(tw-.025,.13,td-.025,x-w/2+tw*(i+.5),y-.09,z-d/2+td*(j+.5),patiyaMat,roofs);
    for(let offset=-d/2+1.5;offset<d/2;offset+=3){
      const row=z+offset;
      box(w,.075,.33,x,y-.19,row,beamMat,roofs);
      box(w,.54,.075,x,y-.495,row,beamMat,roofs);
      box(w,.075,.33,x,y-.8,row,beamMat,roofs);
      for(const end of [-1,1]){
        const joint=x+end*(w/2-.25);
        box(.32,.024,.34,joint,y-.85,row,metal,roofs);
        for(const dz of [-.1,.1])rod([joint,y-.88,row+dz],[joint,y-.86,row+dz],.034,beamMat,roofs);
      }
    }
  }
  exposedCeiling(4.5,14.2,-3.85,13.2);
  exposedCeiling(7.5,6,2.25,17.2);
  exposedCeiling(12.2,12,0,26.2);
  // Stairwell ceiling is above the next landing, providing clear headroom.
  exposedCeiling(7.5,8,2.25,10.2,17.9);
  // Left-side corridor lines up with the existing bedroom door.
  wall(.16,.8,-1.5,8.8);wall(.16,1.2,-1.5,13.5);wall(.16,3,-1.5,18.7);
  box(.16,1.7,3,-1.5,7.95,10.8,plaster,envelope);
  box(.16,1.7,5,-1.5,7.95,16.7,plaster,envelope);
  wall(7.5,.16,2.25,14.2);
  // U-shaped stair: lower entrance landing and two flights to the next floor.
  const stairStone=granite, rail=mat('#414b47',.35);rail.metalness=.52;
  for(let i=0;i<8;i++){
    const h=(i+1)*.5625;
    for(const [x,base,z,edge] of [[.1,0,8.7+i*.6,-1],[4.1,4.5,12.9-i*.6,1]]){
      // Open, sloping soffit above the return flight leaves real headroom.
      const riserHeight=base?.72:h-.07;
      box(2.9,riserHeight,.6,x,base+h-.07-riserHeight/2,z,base?plaster:stone,extension);
      box(2.94,.07,.65,x,base+h-.035,z+.025*edge,stairStone,extension,.014);
      for(const offset of [.2,.24])box(2.79,.005,.01,x,base+h,z+offset*edge,rail,extension);
    }
  }
  box(7,.25,1.15,2.1,4.4,13.55,stairStone,extension);
  const soffit=box(2.91,.36,6.59,4.1,6.28,10.8,plaster,extension);
  soffit.rotation.x=Math.atan2(4.5,4.8);
  for(let i=0;i<9;i++){
    const z=8.4+i*.6;
    for(const [x,h] of [[1.48,i*.5625],[2.72,9-i*.5625]]){
      rod([x,h-.02,z],[x,h+3,z],.024,rail);
      rod([x,h,z],[x,h+.07,z],.055,rail);
    }
  }
  for(const [h,r] of [[3,.065],[.64,.023]]){
    rod([1.48,h,8.4],[1.48,h+4.5,13.2],r,rail);
    rod([1.48,h+4.5,13.2],[2.72,h+4.5,13.2],r,rail);
    rod([2.72,h+4.5,13.2],[2.72,h+9,8.4],r,rail);
  }
  // Ground-to-first staircase: exposed treads descend through the open first-floor slab.
  const groundStairs=new T.Group();groundStairs.name='visible-ground-to-first-stairs';extension.add(groundStairs);
  for(let i=0;i<8;i++){
    const top=-(i+1)*.5625,z=8.7+i*.6;
    box(2.9,.14,.6,4.1,top-.07,z,stairStone,groundStairs,.012);
    box(2.9,.5625,.09,4.1,top+.28125,z-.29,stone,groundStairs);
    const returnTop=-4.5-(i+1)*.5625,returnZ=12.9-i*.6;
    box(2.9,.14,.6,.1,returnTop-.07,returnZ,stairStone,groundStairs,.012);
    box(2.9,.5625,.09,.1,returnTop+.28125,returnZ+.29,stone,groundStairs);
    for(const x of [2.72,5.48])rod([x,top,z],[x,top+3.28,z],.023,rail,groundStairs);
  }
  box(7.2,.2,1.15,2.1,-4.6,13.55,stairStone,groundStairs);
  box(3,.2,1.5,.1,-9.1,7.8,stairStone,groundStairs);
  for(const x of [-1.5,5.95])box(.18,9,8,x,-4.5,10.8,plaster,groundStairs);
  box(7.5,9,.18,2.25,-4.5,14.12,plaster,groundStairs);
  for(const x of [2.72,5.48])rod([x,3,8.4],[x,-1.5,13.2],.045,rail,groundStairs);
  rod([1.48,-1.5,13.2],[1.48,-6,8.4],.045,rail,groundStairs);
  // Guard the sides of the opening while leaving its approach open.
  for(let z=8.7;z<=13.4;z+=.6)rod([5.79,0,z],[5.79,3.1,z],.022,rail,groundStairs);
  rod([5.79,3.1,8.4],[5.79,3.1,13.5],.04,rail,groundStairs);
  rod([5.79,3.1,13.5],[2.58,3.1,13.5],.04,rail,groundStairs);
  const lowerLight=new T.PointLight('#fff0d8',20,12,2);lowerLight.position.set(4,-2.5,11);groundStairs.add(lowerLight);
  const gate=new T.Group();gate.position.set(2.65,0,8.35);gate.rotation.y=-1.49;extension.add(gate);
  box(.12,3.1,.12,0,1.55,0,rail,gate,.01);
  for(let i=1;i<11;i++)box(.035,2.72,.045,i*.255,1.53,0,rail,gate);
  for(const x of [.08,2.79])box(.07,2.82,.07,x,1.53,0,rail,gate,.01);
  for(const y of [.15,2.9])box(2.8,.075,.075,1.4,y,0,rail,gate,.01);
  for(const y of [.4,2.66])rod([.05,y-.09,.055],[.05,y+.09,.055],.035,chrome,gate);
  box(.26,.24,.075,2.65,2.62,0,rail,gate,.01);
  box(.36,.042,.08,2.66,2.62,.056,chrome,gate,.008);
  // Shared wash lobby leads to a private Western WC and enclosed shower.
  wall(.14,.5,1.4,14.45);wall(.14,3,1.4,18.7);box(.14,1.7,2.5,1.4,7.95,15.95,plaster,envelope);wall(7.5,.16,2.25,20.2);
  const bathStone=stone.clone();bathStone.color.set('#dad6cb');bathStone.roughness=.58;
  const bathFloor=box(7.3,.06,5.7,2.25,.045,17.2,bathStone,extension);
  const bathUV=bathFloor.geometry.attributes.uv;
  for(let i=0;i<bathUV.count;i++)bathUV.setXY(i,4*bathUV.getX(i),3*bathUV.getY(i));
  for(let i=1;i<6;i++)box(7.2,.004,.012,2.25,.076,14.35+i*.95,grout,extension);
  for(let i=1;i<8;i++)box(.012,.004,5.7,-1.4+i*.9125,.076,17.2,grout,extension);
  // Glazed rectangular wall tiles, with recessed joints along the wet walls.
  const glazed=tile.clone();glazed.roughness=.25;glazed.color.set('#fafaf6');
  for(let i=0;i<6;i++){
    for(let j=0;j<4;j++)box(1.81,1.11,.035,-.49+j*1.82,.64+i*1.12,20.1,glazed,envelope);
    for(let j=0;j<3;j++)box(.035,1.11,1.91,5.88,.64+i*1.12,15.28+j*1.92,glazed,envelope);
  }
  // Both sides stay detailed as the door swings through its range.
  function hardware(parent,width,thickness){
    for(const y of [.7,3.5,6.3])rod([.012,y-.12,thickness/2],[.012,y+.12,thickness/2],.028,chrome,parent);
    const x=width-.24;
    for(const side of [-1,1]){
      const face=side*thickness/2,lever=face+side*.16;
      box(.16,.49,.036,x,3.37,face,metal,parent,.01);
      rod([x,3.5,face],[x,3.5,lever],.045,chrome,parent);
      box(.37,.067,.067,x-.145,3.5,lever,chrome,parent,.022);
      rod([x,3.25,face],[x,3.25,face+side*.046],.047,chrome,parent);
      box(.013,.05,.012,x,3.25,face+side*.05,dark,parent);
    }
    box(.012,.31,.08,width,3.4,0,chrome,parent);
    box(.04,.085,.043,width,3.48,0,metal,parent,.008);
  }
  // Privacy partition and an open WC door, keeping its approach clear.
  wall(.35,.14,-1.325,17.2);wall(.35,.14,1.225,17.2);
  box(2.2,1.7,.14,-.05,7.95,17.2,plaster,envelope);
  const wcDoor=new T.Group();wcDoor.position.set(-1.15,0,17.2);wcDoor.rotation.y=-1.45;extension.add(wcDoor);
  box(2.15,6.94,.1,1.075,3.56,0,oak,wcDoor,.014);hardware(wcDoor,2.15,.1);
  for(const x of [-1.2,1.1])box(.116,7.1,.226,x-.003,3.55,17.2,teak,envelope,.01);
  box(2.4,.1,.226,-.05,7.065,17.2,teak,envelope,.01);
  // Continuous ceramic walls roll over the lip and down into the bowl.
  const wcParts=[turn([
    [0,.076],[.37,.076],[.41,.09],[.42,.15],[.395,.25],[.37,.54],[.39,.68],
    [.49,.87],[.556,1.04],[.575,1.24],[.575,1.31],[.55,1.35],[.47,1.35],
    [.442,1.325],[.437,1.26],[.46,1.22],[.44,1.12],[.35,.98],[.21,.89],[.155,.74],[0,.73]
  ],0,0,18.9,white,extension,1.39)];
  const bowlWater=mat('#adcad1',.08);
  wcParts.push(cylinder(.313,.013,0,.95,18.9,bowlWater,extension));wcParts.at(-1).scale.z=1.39;
  // Seat and lid share a rear hinge so both can be lifted.
  const seatPivot=new T.Group();seatPivot.position.set(0,1.44,19.42);extension.add(seatPivot);
  turn([[.36,0],[.37,-.045],[.49,-.055],[.515,-.025],[.51,.014],[.49,.038],[.39,.038],[.36,0]],0,-.015,-.52,white,seatPivot,1.39);
  const lidPivot=new T.Group();lidPivot.position.set(0,1.53,19.44);extension.add(lidPivot);
  turn([[0,-.03],[.475,-.03],[.52,-.018],[.52,.005],[.495,.026],[.28,.04],[0,.044]],0,0,-.54,white,lidPivot,1.4);
  for(const x of [-.24,.24])rod([x-.07,1.43,19.38],[x+.07,1.43,19.38],.056,chrome);
  wcParts.push(box(1.16,1.57,.45,0,1.9,19.84,white,extension,.08),
    box(1.18,.07,.48,0,2.73,19.84,white,extension,.035),
    box(.68,1,.46,0,.94,19.59,white,extension,.07));
  const flushPlate=cylinder(.105,.025,0,2.77,19.84,chrome,extension);
  flushPlate.userData.dynamic=true;wcParts.push(flushPlate);
  const swirlCanvas=document.createElement('canvas');swirlCanvas.width=swirlCanvas.height=256;{const q=swirlCanvas.getContext('2d');q.translate(128,128);for(let a=0;a<6;a++){q.beginPath();for(let t=0;t<1;t+=.01){const r=t*120,ang=a*Math.PI/3+t*5.5;q.lineTo(Math.cos(ang)*r,Math.sin(ang)*r);}q.strokeStyle='rgba(255,255,255,.75)';q.lineWidth=7;q.stroke();}}
  const swirlMap=new T.CanvasTexture(swirlCanvas);swirlMap.colorSpace=T.SRGBColorSpace;
  const swirl=new T.Mesh(new T.CircleGeometry(.31,40),new T.MeshBasicMaterial({map:swirlMap,transparent:true,opacity:0,depthWrite:false}));swirl.rotation.x=-Math.PI/2;swirl.scale.set(1,1.38,1);swirl.position.set(0,.96,18.9);swirl.visible=false;swirl.userData.noPick=true;extension.add(swirl);
  let flushTime=-1;
  tube([[-.8,2,20.04],[-.95,1.4,19.6],[-.8,.7,19.3],[-.72,1.92,19.85]],.021,chrome,extension);
  rod([-.8,2,20.1],[-.8,2,19.92],.071,chrome);
  rod([-.72,1.9,19.85],[-.72,2.3,19.97],.048,chrome);
  rod([-.72,2.29,19.97],[-.72,2.3,19.8],.059,chrome);
  box(.16,.11,.16,-.72,2.1,20.015,metal,extension,.014);
  // Shower enclosure entered from the wash area through its open left end.
  const showerGlass=glass.clone();showerGlass.opacity=.15;showerGlass.depthWrite=false;
  for(const pane of [box(.035,6.5,2.8,2.7,3.4,18.7,showerGlass,extension),box(1.65,6.5,.035,5.05,3.4,17.3,showerGlass,extension)]){
    pane.castShadow=false;pane.userData.noPick=true;
  }
  for(const y of [.18,6.65]){
    box(.062,.048,2.8,2.7,y,18.7,chrome,extension);
    box(1.65,.048,.062,5.05,y,17.3,chrome,extension);
  }
  for(const [x,z] of [[2.7,20.07],[2.7,17.3],[4.225,17.3],[5.84,17.3]])box(.046,6.5,.046,x,3.4,z,chrome,extension);
  const showerParts=[box(3.2,.09,2.8,4.3,.13,18.7,white,extension,.018)];
  showerParts.push(rod([5.66,3.5,19.5],[5.66,7,19.5],.034,chrome),
    rod([5.66,7,19.5],[5.05,7,19.5],.034,chrome),
    cylinder(.32,.065,5.05,6.95,19.5,chrome,extension),
    box(.07,.5,.27,5.82,3.6,19.5,chrome,extension,.022),
    rod([5.83,3.58,19.5],[5.58,3.58,19.5],.098,chrome),
    box(.065,.048,.32,5.56,3.58,19.61,chrome,extension,.016));
  rod([5.86,6.5,19.5],[5.66,6.5,19.5],.045,chrome);
  cylinder(.285,.008,5.05,6.916,19.5,metal,extension);
  for(let i=0;i<36;i++){
    const angle=i*2.4,r=Math.sqrt(i/36)*.265,x=5.05+Math.cos(angle)*r,z=19.5+Math.sin(angle)*r;
    box(.02,.012,.02,x,6.91,z,dark,extension);
  }
  box(.4,.015,.4,4.7,.182,19.6,chrome,extension);
  for(let i=-3;i<=3;i++)box(.29,.004,.024,4.7,.191,19.6+i*.041,dark,extension);
  // Rain-head water: short falling streaks recycled each frame while the valve is open.
  const DROPS=mobile?144:288,dropState=new Float32Array(DROPS*4),dropPositions=new Float32Array(DROPS*6);
  const resetDrop=(i,y=6.9)=>{const a=Math.random()*Math.PI*2,r=Math.sqrt(Math.random())*.27;dropState[i*4]=Math.cos(a)*r;dropState[i*4+1]=Math.sin(a)*r;dropState[i*4+2]=y;dropState[i*4+3]=13+Math.random()*6;};
  for(let i=0;i<DROPS;i++)resetDrop(i,.2+Math.random()*6.7);
  const dropGeometry=new T.BufferGeometry();dropGeometry.setAttribute('position',new T.BufferAttribute(dropPositions,3).setUsage(T.DynamicDrawUsage));
  const showerWater=new T.LineSegments(dropGeometry,new T.LineBasicMaterial({color:'#dcefff',transparent:true,opacity:.55,depthWrite:false}));showerWater.frustumCulled=false;showerWater.visible=false;showerWater.userData.noPick=true;extension.add(showerWater);
  let showerOn=false,tapOn=false;
  box(2.06,1.65,1.23,4.78,1.35,14.91,teak,extension,.025);
  for(const y of [.94,1.76]){
    box(2.03,.79,.055,4.78,y,15.555,oak,extension,.013);
    box(.66,.046,.068,4.78,y+.21,15.62,metal,extension,.011);
  }
  const basinParts=[box(2.21,.12,1.35,4.75,2.25,15,white,extension,.025)];
  basinParts.push(turn([[0,0],[.42,0],[.58,.035],[.69,.11],[.766,.236],[.78,.33],[.763,.35],
    [.726,.35],[.70,.324],[.68,.235],[.59,.156],[.44,.102],[.28,.076],[.095,.061],[0,.061]],
    4.75,2.308,15.07,white,extension,.59),
    cylinder(.076,.014,4.75,2.377,15.07,chrome,extension),
    cylinder(.076,.75,5.38,2.68,14.55,chrome,extension),
    box(.115,.066,.65,5.19,3.015,14.8,chrome,extension,.018),
    cylinder(.041,.064,5.017,2.966,15.027,chrome,extension),
    box(.081,.04,.265,5.38,3.09,14.62,chrome,extension,.013));
  basinParts[4].rotation.y=-.633;
  const tapStream=new T.Mesh(new T.CylinderGeometry(.025,.017,.553,12,1,true),new T.MeshPhysicalMaterial({color:'#e4f3fb',roughness:.05,transparent:true,opacity:.6,depthWrite:false}));
  tapStream.position.set(5.017,2.661,15.027);tapStream.visible=false;tapStream.userData.noPick=true;extension.add(tapStream);
  box(2.14,2.2,.06,4.78,4.3,14.32,metal,extension,.025);
  const toiletMirror=createMirror(2.05,2.1,extension);toiletMirror.name='toilet-vanity-live-mirror';toiletMirror.position.set(4.78,4.3,14.358);

  // Front room: a quiet lounge, dining/work table, media wall and balcony opening.
  wall(.4,.18,-5.8,20.2);box(3,1.7,.18,-4.1,7.95,20.2,plaster,envelope);wall(1.1,.18,-2.05,20.2); // The entrance aligns with the passage.
  // Masonry balcony wall: one normal 3 ft timber door and one grilled window.
  // The clear doorway remains centered on the walking route.
  wall(4.5,.45,-3.75,32.2);wall(.3,.45,1.65,32.2);wall(1,.45,5.5,32.2);
  box(3,1.8,.45,0,7.9,32.2,plaster,envelope);
  box(3.2,3,.45,3.4,1.5,32.2,plaster,envelope);box(3.2,1.5,.45,3.4,8.05,32.2,plaster,envelope);
  barriers.push({x:3.4,z:32.2,w:3.2,d:.45});
  for(const x of [-1.53,1.53])box(.13,7.1,.48,x,3.55,32.2,teak,extension,.015);
  box(3.2,.13,.48,0,7.04,32.2,teak,extension,.015);
  const balconyDoor=new T.Group();balconyDoor.position.set(-1.46,0,32.2);balconyDoor.rotation.y=-1.48;extension.add(balconyDoor);
  box(2.92,6.88,.13,1.46,3.53,0,teak,balconyDoor,.018);
  for(const side of [-1,1])for(const x of [.78,2.13])for(const y of [1.82,5.08]){
    box(1.08,2.78,.045,x,y,side*.082,teak,balconyDoor,.017);
    for(const dx of [-.58,.58])box(.055,2.91,.047,x+dx,y,side*.082,oak,balconyDoor,.009);
    for(const dy of [-1.43,1.43])box(1.11,.055,.047,x,y+dy,side*.082,oak,balconyDoor,.009);
  }
  hardware(balconyDoor,2.92,.13);
  box(2.94,.055,.56,0,.055,32.2,granite,extension,.012);
  // Limited clear glazing, deep reveals and a practical powder-coated MS grille.
  const clearGlass=glass.clone();clearGlass.color.set('#dae2dc');clearGlass.opacity=.15;clearGlass.roughness=.09;clearGlass.depthWrite=false;
  for(const x of [1.83,3.4,4.97])box(.1,4.2,.24,x,5.15,32.18,teak,extension,.01);
  for(const y of [3.05,7.25])box(3.25,.09,.26,3.4,y,32.18,teak,extension,.01);
  for(const x of [2.615,4.185]){
    box(1.47,4.11,.016,x,5.15,32.16,clearGlass,extension).castShadow=false;
    for(const dx of [-.69,.69]){
      box(.085,4.11,.14,x+dx,5.15,32.15,oak,extension,.008);
      box(.019,3.93,.047,x+dx*.924,5.15,32.15,dark,extension);
    }
    for(const y of [3.14,7.16])box(1.32,.095,.14,x,y,32.15,oak,extension,.008);
  }
  box(3.55,.09,.8,3.4,2.99,32.17,granite,extension,.012);
  for(let i=-4;i<=4;i++)box(.035,4.11,.035,3.4+i*.35,5.15,32.395,metal,extension);
  for(const y of [3.07,4.5,5.8,7.23])box(3.28,.045,.035,3.4,y,32.43,metal,extension);
  for(const x of [3.30,3.50]){
    box(.075,.32,.05,x,5.08,32.065,metal,extension,.008);
    for(const y of [5,5.16])box(.043,.043,.12,x,y,31.995,chrome,extension);
    rod([x,4.97,31.94],[x,5.19,31.94],.026,chrome);
  }
  // Chajja over the opening, with a drip edge and plaster soffit.
  box(12.4,.22,1.6,0,7.65,32.85,plaster,extension,.02);
  box(12.25,.08,.06,0,7.51,33.52,stone,extension);
  // Gathered cotton. Each pleat fans out below its ring, curving into a heavy hem.
  const curtain=upholstery.clone();curtain.color.set('#e8dfcb');curtain.side=T.DoubleSide;
  for(const side of [-1,1]){
    const x=3.4+side*1.53;
    const geo=new T.PlaneGeometry(1,1,36,22),{position:p,uv}=geo.attributes;
    for(let i=0;i<p.count;i++){
      const u=p.getX(i),t=.5-p.getY(i);
      const a=8*Math.PI*u+.6*Math.sin(t*3+u*4+side);
      p.setXYZ(i,u*(.64+.38*t)-side*.06*t,
        -4.94*t-.038*Math.cos(a)*t*t,
        (.08+.036*t)*Math.sin(a)+.011*Math.sin(2*a)-.052*t*t);
      uv.setXY(i,u+.5,3*t);
    }
    geo.computeVertexNormals();
    const drape=new T.Mesh(geo,curtain);drape.position.set(x,7.365,31.61);drape.castShadow=true;drape.receiveShadow=true;extension.add(drape);
    for(let i=-2;i<=2;i++){
      const ring=new T.Mesh(new T.TorusGeometry(.062,.011,6,16),metal);
      ring.position.set(x+i*.16,7.42,31.61);ring.rotation.y=Math.PI/2;extension.add(ring);
    }
    const end=3.4+side*2;
    rod([end,7.42,31.61],[end,7.42,32],.028,metal);
    rod([end,7.42,31.61],[end+side*.1,7.42,31.61],.054,metal);
  }
  rod([1.4,7.42,31.61],[5.4,7.42,31.61],.028,metal);
  const carpet=box(7,.053,6,-.3,.052,26.9,upholstery,extension,.023);
  const carpetUV=carpet.geometry.attributes.uv;
  for(let i=0;i<carpetUV.count;i++)carpetUV.setXY(i,5*carpetUV.getX(i),4*carpetUV.getY(i));
  for(const inset of [.12,.18,.21])for(const side of [-1,1]){
    box(.016,.004,6-2*inset,-.3+side*(3.5-inset),.079,26.9,sage,extension);
    box(7-2*inset,.004,.016,-.3,.079,26.9+side*(3-inset),sage,extension);
  }
  // Sewn seats and backs share the bedroom upholstery geometry. The whole sofa
  // is pickable, including its pillows, with one parent for the moving camera pose.
  const frontSofa=new T.Group(),frontSofaParts=[frontSofa];extension.add(frontSofa);
  frontSofa.position.set(-4.25,0,26.3);frontSofa.rotation.y=Math.PI/2;
  const paddedSage=sage.clone(),paddedLinen=upholstery.clone();
  paddedSage.vertexColors=paddedLinen.vertexColors=true;
  box(6.94,.49,2.7,0,.62,0,sage,frontSofa,.114);
  box(6.5,1.66,.41,0,1.63,-1.12,sage,frontSofa,.112);
  for(const x of [-3.39,3.39]){
    box(.45,1.53,2.7,x,1.15,0,sage,frontSofa,.133);
    softPad(frontSofa,paddedSage,'arm',.44,2.6,.16).position.set(x,1.91,0);
  }
  for(const x of [-3,0,3])for(const z of [-.92,.92]){
    rod([x,.026,z],[x,.42,z],.051,teak,frontSofa,.074);
  }
  for(const x of [-2.11,0,2.11]){
    const seat=softPad(frontSofa,paddedSage,'seat',2.085,2.23,.39,x);
    seat.position.set(x,1.05,.23);
    const back=softPad(frontSofa,paddedSage,'back',2.073,1.41,.39,x+.8);
    back.position.set(x,1.86,-.71);back.rotation.x=Math.PI/2-.16+.01*x;
    if(x){
      const pillow=softPad(frontSofa,paddedLinen,'pillow',.93,.91,.35,x);
      pillow.position.set(x*1.13,1.69,-.235);
      pillow.rotation.set(Math.PI/2-.35,.09*x,-.08*x);
    }
  }
  // A slim bullnose around the timber top catches the window reflection.
  cylinder(1.275,.106,-.8,1.45,26.8,teak,extension);
  turn([[1.264,-.052],[1.29,-.047],[1.304,-.022],[1.304,.028],[1.294,.044],[1.264,.052]],-.8,1.45,26.8,teak);
  turn([[0,0],[.722,0],[.735,.025],[.72,.068],[.409,.09],[.364,.15],[.32,1.18],[.49,1.26],[.5,1.32],[0,1.32]],-.8,.08,26.8,dark);
  const book=new T.Group();book.position.set(-.96,1.505,26.54);book.rotation.y=.36;extension.add(book);
  for(const y of [.006,.1])box(.71,.012,.93,0,y,0,sage,book,.005);
  box(.69,.083,.9,.003,.053,0,cream,book,.005);
  box(.025,.1,.93,-.35,.053,0,sage,book,.009);
  turn([[0,0],[.094,0],[.109,.02],[.133,.221],[.131,.23],[.12,.23],[.09,.022],[0,.022]],-.51,1.504,27.18,white);
  tube([[-.38,1.69,27.18],[-.29,1.676,27.18],[-.308,1.592,27.18],[-.405,1.546,27.18]],.014,white,extension);
  cylinder(.119,.009,-.51,1.69,27.18,teak,extension);
  box(.18,3.6,5.5,5.8,4.8,26.6,oak,extension,.02);box(.12,2.6,4.5,5.65,4.9,26.6,dark,extension,.025);
  // A real bundled nature clip, independent of the computer wallpaper.
  const tvVideo=document.createElement('video');tvVideo.dataset.frontTvVideo='';
  tvVideo.src=videoURL;tvVideo.muted=true;tvVideo.defaultMuted=true;
  tvVideo.loop=true;tvVideo.playsInline=true;tvVideo.preload='auto';tvVideo.setAttribute('playsinline','');
  tvVideo.setAttribute('aria-hidden','true');tvVideo.tabIndex=-1;
  tvVideo.style.cssText='position:fixed;width:1px;height:1px;left:-10px;top:-10px;opacity:0;pointer-events:none';
  document.getElementById('room-three-view').appendChild(tvVideo);
  const tvVideoMap=new T.VideoTexture(tvVideo);tvVideoMap.colorSpace=T.SRGBColorSpace;
  const frontTvMaterial=new T.MeshBasicMaterial({map:tvVideoMap,toneMapped:false});
  // Attach the picture in world coordinates so the mirrored floor plan cannot reverse it.
  const tvSurface=new T.Mesh(new T.PlaneGeometry(4.25,2.4),frontTvMaterial);
  tvSurface.name='front-room-tv-playing-real-nature-video';tvSurface.position.set(-5.575,4.9,26.6);tvSurface.rotation.y=Math.PI/2;tvSurface.userData.frontTv=true;model.add(tvSurface);
  sphere(5.579,3.635,28.57,.007,.007,.007,warmLight,extension);
  box(.018,.025,.18,5.577,3.625,26.6,metal,extension);
  const tvOffMaterial=mat('#080d10',.32);
  let tvRequested=true,tvInRoom=false,tvPlayPending=false,tvFailed=false;
  function syncTv(){
    const active=tvRequested&&tvInRoom&&!document.hidden&&!tvFailed;
    if(active&&tvVideo.paused&&!tvPlayPending){
      tvPlayPending=true;const attempt=tvVideo.play();
      if(attempt)attempt.catch(()=>{}).finally(()=>{tvPlayPending=false;});else tvPlayPending=false;
    }else if(!active&&!tvVideo.paused)tvVideo.pause();
  }
  tvVideo.addEventListener('error',()=>{tvFailed=true;tvVideo.dataset.status='unavailable';});
  tvVideo.addEventListener('playing',()=>{tvVideo.dataset.status='playing';});
  tvVideo.addEventListener('pause',()=>{tvVideo.dataset.status='paused';});
  document.addEventListener('visibilitychange',syncTv);

  box(1.1,.65,5.5,5.35,.8,26.6,teak,extension,.022);
  for(const z of [24.8,26.6,28.4]){
    box(.048,.568,1.775,4.777,.8,z,oak,extension,.01);
    box(.037,.039,.58,4.742,1,z,metal,extension,.008);
  }
  box(3.3,.15,2.5,2.8,2.5,22.1,oak,extension,.039);
  box(2.94,.077,2.14,2.8,2.386,22.1,teak,extension,.018);
  for(const x of [1.4,4.2])for(const z of [21.1,23.1])rod([x,.026,z],[x,2.37,z],.055,metal,extension,.078);
  for(const x of [1.6,4]){
    softPad(extension,paddedSage,'seat',1.19,1.21,.18,x).position.set(x,1.4,24.1);
    const back=softPad(extension,paddedSage,'back',1.17,1.04,.19,x);
    back.position.set(x,2.23,24.69);back.rotation.x=-Math.PI/2+.14;
    for(const dx of [-.4,.4]){
      rod([x+dx*1.24,.026,23.59],[x+dx,1.34,23.72],.03,metal,extension,.045);
      rod([x+dx*1.24,.026,24.69],[x+dx,1.34,24.54],.03,metal,extension,.045);
      rod([x+dx,1.34,24.54],[x+dx,2.12,24.67],.036,metal);
      rod([x+dx,1.32,23.72],[x+dx,1.32,24.54],.035,metal);
    }
  }
  // Switch plates, sockets, skirting and a modest wall light.
  const plateMeshes=[];
  for(const [x,z,side] of [[-1.9,20.31,1],[-2,31.955,-1]]){
    const plate=new T.Group();plate.position.set(x,4.1,z);extension.add(plate);plateMeshes.push(plate);
    box(.55,.4,.04,0,0,0,cream,plate,.015);
    for(const dx of [-.14,0,.14]){
      box(.118,.202,.013,dx,0,.021*side,grout,plate,.005);
      box(.105,.185,.035,dx,0,.037*side,white,plate,.01).rotation.x=.115*side;
    }
  }
  box(.035,.42,.7,5.87,1.4,25.5,cream,extension,.012);
  for(const z of [25.33,25.47,25.68])box(.02,.06,.025,5.84,1.4,z,dark,extension);
  for(const x of [-5.87,5.87])box(.055,.28,11.7,x,.15,26.2,granite,extension);
  box(1.34,.29,.16,0,7.7,20.365,metal,envelope,.025);
  box(1.24,.204,.11,0,7.7,20.487,warmLight,envelope,.025);
  // A conventional three-blade ceiling fan, suspended below the exposed girders.
  const fanMetal=mat('#d7d0bd',.38),fanTrim=mat('#918875',.42);
  const frontFan=new T.Group();frontFan.name='front-room-working-ceiling-fan';frontFan.position.set(0,0,26.4);extension.add(frontFan);
  turn([[0,0],[.072,.015],[.245,.16],[.252,.255],[0,.255]],0,8.51,0,fanMetal,frontFan);
  cylinder(.039,1.24,0,7.93,0,fanTrim,frontFan);
  turn([[0,0],[.214,.012],[.31,.071],[.356,.145],[.359,.27],[.335,.31],[.14,.36],[.084,.43],[0,.43]],0,6.98,0,fanMetal,frontFan);
  cylinder(.36,.021,0,7.238,0,fanTrim,frontFan);
  cylinder(.175,.035,0,6.986,0,fanTrim,frontFan);
  const ceilingRotor=new T.Group();ceilingRotor.position.y=7.12;frontFan.add(ceilingRotor);
  for(let i=0;i<3;i++){
    const bladePivot=new T.Group();bladePivot.rotation.y=i*Math.PI*2/3;ceilingRotor.add(bladePivot);
    const shape=new T.Shape();shape.moveTo(.24,-.1);shape.lineTo(1.9,-.22);shape.quadraticCurveTo(2.4,-.26,2.45,-.06);shape.lineTo(2.42,.17);shape.quadraticCurveTo(2.2,.26,1.9,.19);shape.lineTo(.24,.1);shape.closePath();
    const blade=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:.028,bevelEnabled:true,bevelSize:.015,bevelThickness:.01,bevelSegments:2,steps:1}),fanMetal);blade.rotation.x=Math.PI/2;blade.rotation.y=.04;blade.castShadow=true;blade.receiveShadow=true;bladePivot.add(blade);
    box(.65,.06,.13,.5,.025,0,fanTrim,bladePivot,.012);
  }
  // Simple empty balcony with flooring and a continuous guardrail.
  const deck=tile.clone(),deckMap=floorMap.clone();deckMap.repeat.set(2,2/3);deck.map=deckMap;deck.bumpMap=deckMap;deck.color.set('#b7b4a8');deck.roughness=.86;
  box(12,.08,4,0,.04,34.2,deck,extension);
  for(let x=-6;x<=6;x+=2)box(.012,.006,4,x,.085,34.2,grout,extension);
  for(const z of [32.2,34.2,36.2])box(12,.006,.012,0,.085,z,grout,extension);
  for(const x of [-5.9,5.9]){
    box(.127,.1,3.8,x,3.3,34.2,rail,extension,.024);
    box(.063,.067,3.8,x,.28,34.2,rail,extension);
    for(let i=1;i<12;i++)rod([x,.29,32.3+i*.315],[x,3.28,32.3+i*.315],.019,rail);
  }
  box(11.94,.1,.127,0,3.3,36.1,rail,extension,.024);
  box(11.8,.067,.063,0,.28,36.1,rail,extension);
  for(let i=0;i<=36;i++){
    const x=(i/36-.5)*11.8;
    if(i%9)rod([x,.29,36.1],[x,3.28,36.1],.019,rail);
    else{
      box(.099,3.2,.099,x,1.68,36.1,rail,extension,.009);
      box(.21,.059,.21,x,.11,36.1,rail,extension,.01);
      box(.11,.041,.11,x,3.22,36.1,chrome,extension);
    }
  }

  // A restrained neighboring roofscape replaces the blank exterior in front views.
  // It is hidden in the finished bedroom and in the floor-plan view.
  const outdoors=new T.Group();extension.add(outdoors);
  function skyMap(){
    const w=mobile?512:1024,h=w/2,c=document.createElement('canvas');c.width=w;c.height=h;
    const q=c.getContext('2d'),gradient=q.createLinearGradient(0,0,0,h);
    gradient.addColorStop(0,'#5481b0');gradient.addColorStop(.36,'#8ab6db');
    gradient.addColorStop(.495,'#f0e5d2');gradient.addColorStop(.6,'#b6b5ae');
    q.fillStyle=gradient;q.fillRect(0,0,w,h);
    // Bake a soft, horizontally seamless band of clouds into the dome once.
    const noise=Float32Array.from({length:128*64},random);
    const smooth=t=>t*t*(3-2*t);
    function layer(x,y,size){
      const u=x*size,v=y*size,i=Math.floor(u),j=Math.floor(v);
      const a=i&(size-1),b=(i+1)&(size-1),lo=(j&63)*128,hi=((j+1)&63)*128;
      const dx=smooth(u-i),dy=smooth(v-j);
      return (noise[a+lo]*(1-dx)+noise[b+lo]*dx)*(1-dy)+(noise[a+hi]*(1-dx)+noise[b+hi]*dx)*dy;
    }
    const pixels=q.getImageData(0,0,w,h/2);
    for(let y=0;y<h/2;y++)for(let x=0;x<w;x++){
      const u=x/w,v=y/h,k=4*(x+y*w);
      const cloud=.52*layer(u,v,8)+.26*layer(u,v,16)+.13*layer(u,v,32)+.065*layer(u,v,64)+.032*layer(u,v,128);
      const alpha=smooth(T.MathUtils.clamp((cloud-.49)*3.2,0,1))*.84*Math.sin(v*Math.PI*2);
      for(let i=k;i<k+3;i++)pixels.data[i]+=(253-pixels.data[i])*alpha;
    }
    q.putImageData(pixels,0,0);
    const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;return map;
  }
  const skyMaterial=new T.MeshBasicMaterial({map:skyMap(),side:T.BackSide,depthWrite:false});
  const sky=new T.Mesh(new T.SphereGeometry(150,32,20),skyMaterial);
  sky.position.set(0,1,28);sky.userData.noPick=true;sky.renderOrder=20;outdoors.add(sky);
  const road=mat('#9d998e',.98);road.map=graniteMap.clone();road.map.repeat.set(28,28);
  box(190,.15,150,0,-10.8,35,road,outdoors);
  for(const z of [38,49.8]){
    box(100,.37,3.5,0,-10.55,z,plaster,outdoors);
    const edge=z===38?1.75:-1.75;
    for(let i=-16;i<=16;i++)box(2.985,.43,.45,i*3,-10.54,z+edge,stone,outdoors);
  }
  const paneLight=mat('#657273',.24);paneLight.emissive.set('#ffd39b');
  const paneShade=mat('#354549',.25);
  for(const [x,z,w,h,color] of [[-19,57,14,19.8,'#cec4ac'],[0,58,16.6,11.7,'#d1cdc1'],[20,56,15,18.5,'#b5bdb6']]){
    const facade=plaster.clone();facade.color.set(color);box(w,h,12,x,-10.6+h/2,z,facade,outdoors);
    const top=-10.6+h;box(w+.4,.25,12.4,x,top,z,stone,outdoors);
    for(const dx of [-w/2,w/2])box(.22,2.1,12,x+dx,top+1.1,z,facade,outdoors);
    box(w,2.1,.22,x,top+1.1,z-6,facade,outdoors);
    box(w+.26,.136,.44,x,top+2.21,z-6,cream,outdoors);
    const tankX=x+(x>0?-3.7:3.7);
    turn([[0,.1],[1.13,.1],[1.26,.25],[1.26,2.98],[1.2,3.12],[.66,3.4],[.6,3.56],[0,3.56]],tankX,top,z+1,dark,outdoors);
    for(const y of [.8,1.46,2.12,2.78])cylinder(1.305,.088,tankX,top+y,z+1,dark,outdoors);
    rod([x+w/2-.23,top+1.12,z-6.21],[x+w/2-.23,-10.42,z-6.21],.085,cream,outdoors);
    for(let j=0;j<Math.floor(h/9);j++){
      const y=-5.35+j*9;
      if(j)box(w+.31,.26,12.75,x,y-4.46,z-.11,cream,outdoors);
      for(const dx of [-.313,0,.313]){
        const wx=x+dx*w;
        box(3.31,4.56,.18,wx,y,z-6.04,dark,outdoors);
        for(const side of [-1,1]){
          box(1.48,4.23,.036,wx+side*.78,y,z-6.145,random()>.45?paneShade:paneLight,outdoors);
          box(.072,4.43,.082,wx+side*1.59,y,z-6.182,cream,outdoors);
        }
        box(3.67,.15,1,wx,y+2.33,z-6.43,cream,outdoors);
        box(3.47,.16,.53,wx,y-2.24,z-6.24,stone,outdoors);
        for(const py of [-.9,.95])box(3.22,.056,.046,wx,y+py,z-6.21,metal,outdoors);
      }
    }
  }
  // A staggered second row brings perspective to the space between nearby houses.
  const skyline=mat('#b4bdbb',.9);
  for(let i=-5;i<=5;i++){
    const h=10+random()*15,w=13+random()*6,x=i*15,z=77+random()*10;
    box(w,h,15,x,-10.58+h/2,z,skyline,outdoors);
    box(w+.44,.22,15.3,x,h-10.58,z,cream,outdoors);
    box(w*.32,4,7,x+3,h-8.58,z,skyline,outdoors);
    for(const dx of [-.3,0,.3])box(2.85,3.93,.2,x+dx*w,h-15.91,z-7.46,random()>.66?paneLight:paneShade,outdoors);
  }
  const lights=[];
  for(const z of [10,17,25,30]){const light=new T.PointLight('#fff0dd',8,13,2);light.position.set(-2,7.4,z);extension.add(light);lights.push(light);}
  let frontLightsOn=true,frontLevel=1;const skyNight=new T.Color('#34446a'),skyDusk=new T.Color('#f2a77e');
  const frontLights=lights.filter(light=>light.position.z>20);
  const toWorld=(x,y,z)=>{extension.updateWorldMatrix(true,false);return extension.localToWorld(new T.Vector3(x,y,z));};
  const switchPlates=[[-1.9,4.1,20.35],[-2,4.1,31.94]].map(([x,y,z])=>toWorld(x,y,z));
  function animateFixtures(dt){
    let moving=false;
    if(showerOn||showerWater.visible){
      let active=0;
      for(let i=0;i<DROPS;i++){
        let y=dropState[i*4+2];
        if(y>.2){y-=dropState[i*4+3]*dt;dropState[i*4+2]=y;}
        if(y<=.2){if(showerOn)resetDrop(i);else{dropState[i*4+2]=.2;}}
        y=dropState[i*4+2];const spread=1+(6.9-y)*.05,x=5.05+dropState[i*4]*spread,z=19.5+dropState[i*4+1]*spread;
        const live=y>.2;if(live)active++;
        const k=i*6;
        dropPositions[k]=dropPositions[k+3]=x;dropPositions[k+2]=dropPositions[k+5]=z;
        dropPositions[k+1]=y;dropPositions[k+4]=live?Math.min(6.9,y+.32):y;
      }
      dropGeometry.attributes.position.needsUpdate=true;
      showerWater.visible=active>0;moving=true;
    }
    if(tapOn){tapStream.scale.set(1+Math.sin(performance.now()*.05)*.08,1,1);moving=true;}
    if(flushTime>=0){
      flushTime+=dt;const t=flushTime;
      flushPlate.position.y=2.77-(t<.35?.016:0);
      swirl.visible=true;swirl.rotation.z-=dt*(9-t*2);swirl.material.opacity=Math.max(0,Math.min(.8,t*3,(3.2-t)*.8));
      if(t>3.4){flushTime=-1;swirl.visible=false;flushPlate.position.y=2.77;}
      moving=true;
    }
    return moving;
  }
  return {
    async warmVideo(){
      if(tvVideo.readyState>=2||tvVideo.error)return;
      await new Promise(resolve=>{
        const done=()=>{
          clearTimeout(timer);tvVideo.removeEventListener('loadeddata',done);
          tvVideo.removeEventListener('error',done);resolve();
        };
        const timer=setTimeout(done,3500);
        tvVideo.addEventListener('loadeddata',done);tvVideo.addEventListener('error',done);
      });
    },
    tvSurface,wcDoor,balconyDoor,toWorld,switchPlates,frontFan,wcParts,showerParts,basinParts,frontSofaParts,plateMeshes,seatPivot,lidPivot,animateFixtures,
    flush(){if(flushTime>=0)return false;flushTime=0;return true;},isFlushing(){return flushTime>=0;},
    setShower(on){showerOn=!!on;if(showerOn)showerWater.visible=true;},showerOn(){return showerOn;},
    setTap(on){tapOn=!!on;tapStream.visible=tapOn;},
    tapOn(){return tapOn;},
    setFrontLights(on){frontLightsOn=!!on;},frontLightsOn(){return frontLightsOn;},
    setFrontLevel(level){frontLevel=level;},
    toggleTv(){tvRequested=!tvRequested;syncTv();},
    setTv(on){tvRequested=!!on;syncTv();},
    setTvLevel(level){frontTvMaterial.color.setScalar(level);tvSurface.material=level>.01?frontTvMaterial:tvOffMaterial;},
    tvRequested(){return tvRequested;},
    isVideoPlaying(){return tvInRoom&&!tvVideo.paused&&!tvVideo.ended;},
    dispose(){
      tvVideo.pause();tvVideo.removeAttribute('src');tvVideo.load();tvVideo.remove();
      tvVideoMap.dispose();frontTvMaterial.dispose();tvOffMaterial.dispose();
      document.removeEventListener('visibilitychange',syncTv);
    },
    animate(dt){ceilingRotor.rotation.y=(ceilingRotor.rotation.y+dt*13)%(Math.PI*2);},
    barriers:barriers.map(b=>({...b,x:-b.x})),
    update(interior,night,cameraZ){
      tvInRoom=interior&&cameraZ>20.2&&cameraZ<32.25;syncTv();
      outdoors.visible=interior&&cameraZ>20.3;
      skyMaterial.color.setScalar(1.65).lerp(skyNight,night).lerp(skyDusk,Math.sin(night*Math.PI)*.7);
      paneLight.emissiveIntensity=.018+night*.98;
      roofs.visible=interior;envelope.visible=interior;lowWalls.visible=!interior;
      for(const light of lights)light.intensity=(frontLights.includes(light)?frontLevel:1)*(6+11*night);
      warmLight.emissiveIntensity=frontLevel*(.3+1.1*night);
    }
  };
};
