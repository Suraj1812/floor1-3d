(async () => {
  const loader=window.roomLoader;
  const root = document.getElementById('room-three-view');
  const stage = root.querySelector('.room-stage');
  try {
    if (!window.THREE) throw new Error('The 3D library could not load.');
    await loader.step(10,'Loading the character and room');
    const {artwork,videoURL,model:residentData,surfaces,error}=await loader.media;
    if(error)throw error;
    await loader.step(25,'Making surface textures');
    const T = window.THREE;
    const renderer = new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});

    // Phone GPUs can band shadow/depth comparisons across otherwise flat surfaces.
    // Use direct antialiased lighting plus the existing soft contact shadows there.
    const mobileRendering=window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
    const usePostProcessing=!mobileRendering&&renderer.capabilities.precision==='highp'&&
      renderer.capabilities.isWebGL2&&renderer.extensions.has('EXT_color_buffer_float');
    root.dataset.renderQuality=usePostProcessing?'desktop':'mobile';
    renderer.shadowMap.enabled=usePostProcessing;
    const rendering=window.createRoomRendering(T,renderer,mobileRendering,surfaces);
    let ready=false,dirty=true,lighting,frameDelta=0;
    const dynamic=new Set();
    renderer.shadowMap.type=T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate=false;
    let shadowState='';
    renderer.outputColorSpace=T.SRGBColorSpace;
    renderer.toneMapping=T.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.02;
    stage.appendChild(renderer.domElement);
    const scene=new T.Scene();
    const camera=new T.PerspectiveCamera(39,1,.045,220);
    const model=new T.Group(); scene.add(model);
    const mat=(color,roughness=.7)=>new T.MeshStandardMaterial({color,roughness});
    const plaster=mat('#eeeae3'), edge=mat('#554a3e'), tile=mat('#d5c4a9'), seam=mat('#b5a38b');
    const oak=mat('#ae743b'), oakEdge=mat('#704721'), cream=mat('#f2ecdf');
    const graphite=mat('#242b2e'), metal=mat('#50575a',.34), fabric=mat('#a3a2a2');
    const led=new T.MeshStandardMaterial({color:'#ffe0a3',emissive:'#ffb649',emissiveIntensity:2});
    const glass=new T.MeshPhysicalMaterial({color:'#d6ecf2',transparent:true,opacity:.155,depthWrite:false,roughness:.095,metalness:.12,side:T.DoubleSide});
    // Deterministic, physically scaled surface maps, all generated in code.
    let randomSeed=1406;
    function rand(){randomSeed=(randomSeed*16807)%2147483647;return randomSeed/2147483647;}
    const {texture}=rendering;
    const woodMap=texture('wood');oak.color.set('#ffffff');oak.map=woodMap;oak.bumpMap=woodMap;oak.bumpScale=.006;oak.roughness=.42;
    const woodDark=woodMap.clone();woodDark.needsUpdate=true;oakEdge.map=woodDark;oakEdge.roughness=.5;
    const plasterMap=texture('plaster');plaster.bumpMap=plasterMap;plaster.bumpScale=.006;plasterMap.repeat.set(3,2);
    const clothMap=texture('cloth');clothMap.repeat.set(2,4);fabric.map=clothMap;fabric.bumpMap=clothMap;fabric.bumpScale=.018;fabric.roughness=.98;
    const stoneMap=texture('stone');stoneMap.repeat.set(2,2);tile.map=stoneMap;tile.bumpMap=stoneMap;tile.bumpScale=.004;tile.roughness=.32;tile.color.set('#ffffff');
    const linen=mat('#e4ded1');linen.map=clothMap;linen.bumpMap=clothMap;linen.bumpScale=.012;
    const chrome=new T.MeshStandardMaterial({color:'#b8bebc',metalness:.88,roughness:.22});
    const meshMaterial=mat('#303735');const meshMap=clothMap.clone();meshMap.repeat.set(12,12);meshMaterial.map=meshMap;meshMaterial.bumpMap=meshMap;meshMaterial.bumpScale=.018;
    function box(w,h,d,x,y,z,m,parent=model,round=0){
      const g=rendering.boxGeometry(w,h,d,round);
      const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
    }
    function cylinder(r,h,x,y,z,m,parent=model){const mesh=new T.Mesh(new T.CylinderGeometry(r,r,h,r<.045?12:28),m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;}
    function sphere(x,y,z,sx,sy,sz,m,parent=model){const mesh=new T.Mesh(new T.SphereGeometry(1,sx<.06?12:28,sx<.06?8:16),m);mesh.scale.set(sx,sy,sz);mesh.position.set(x,y,z);mesh.castShadow=true;parent.add(mesh);return mesh;}
    function line3(points,m,parent=model){const g=new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...p)));const o=new T.Line(g,m);parent.add(o);return o;}
    function tube(points,r,m,parent=model){const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));const mesh=new T.Mesh(new T.TubeGeometry(curve,Math.min(32,points.length*4),r,8,false),m);parent.add(mesh);mesh.castShadow=true;return mesh;}
    const contactCanvas=document.createElement('canvas');contactCanvas.width=contactCanvas.height=128;
    const cq=contactCanvas.getContext('2d'),cg=cq.createRadialGradient(64,64,6,64,64,64);cg.addColorStop(0,'rgba(32,24,16,.6)');cg.addColorStop(.5,'rgba(32,24,16,.18)');cg.addColorStop(1,'rgba(32,24,16,0)');cq.fillStyle=cg;cq.fillRect(0,0,128,128);
    const contactMap=new T.CanvasTexture(contactCanvas);
    function contact(w,d,x,z,opacity=.55,y=.04){const m=new T.MeshBasicMaterial({map:contactMap,transparent:true,opacity,depthWrite:false});const p=new T.Mesh(new T.PlaneGeometry(w,d),m);p.rotation.x=-Math.PI/2;p.position.set(x,y,z);p.renderOrder=1;model.add(p);return p;}
    // Actual planar scene captures, refreshed whenever the room renders.
    const liveMirrors=[];let reflectionPass=false;
    function createMirror(width,height,parent=model){
      const size=mobileRendering?704:1280;
      const mirror=new window.RoomReflector(new T.PlaneGeometry(width,height),{
        textureWidth:size,textureHeight:size,clipBias:.003,multisample:mobileRendering?0:Math.min(2,renderer.capabilities.maxSamples),
        textureType:usePostProcessing?T.HalfFloatType:T.UnsignedByteType
      });
      mirror.name='live-planar-mirror';
      const capture=mirror.onBeforeRender;
      mirror.onBeforeRender=function(...args){
        if(reflectionPass)return;
        const reflectedView=args[2];
        if(this===wardrobeMirror && reflectedView.position.z>7.5)return;
        if(this!==wardrobeMirror && reflectedView.position.z<10)return;
        reflectionPass=true;
        try{capture.apply(this,args);}finally{reflectionPass=false;}
      };
      parent.add(mirror);liveMirrors.push(mirror);return mirror;
    }
    await loader.step(35,'Building the bedroom');
    // Feet are the model's native units; front is positive Z.
    box(12.5,.35,12.5,0,-.22,0,edge);
    box(12,.1,12,0,-.025,0,tile);
    for(let k=-6;k<=6;k+=2){box(.012,.004,12,k,.031,0,seam);box(12,.004,.012,0,.031,k,seam);}
    contact(4.1,7.3,4.35,2.65,.6);contact(3.4,5.8,4.4,-3.4,.4);contact(2.6,2.7,2.35,-3.55,.4);
    contact(1.3,12,-5.8,0,.3);contact(12,1.2,0,-5.8,.3);contact(1.3,12,5.8,0,.3);
    const walls={};
    function wall(name,w,d,x,z){const g=new T.Group();model.add(g);box(w,8.8,d,x,4.4,z,plaster,g);box(w+.052,.235,d+.052,x,.145,z,cream,g,.009);walls[name]=g;return g;}
    const back=wall('back',12.4,.18,0,-6.1), left=wall('left',.18,12,-6.1,0), right=wall('right',.18,12,6.1,0);
    const peachWall=mat('#c3a38f',.93);peachWall.bumpMap=plasterMap;peachWall.bumpScale=.006;
    left.children[0].material=peachWall;
    right.children[0].material=plaster;
    // Full anime-side wall in the reference's warm peach-beige; other walls off-white.
    back.children[0].material=plaster;
    const slat=mat('#ece2d2',.8);slat.map=woodMap;
    for(let z=-5.7;z<-1.35;z+=.15)box(.055,4.55,.075,5.978,5.225,z,slat,right,.012);
    // Front opening assembly: 3 ft door, 5 ft window, 2.5 ft sill.
    const front=new T.Group();model.add(front);walls.front=front;
    box(.25,8.8,.18,-6,4.4,6.1,plaster,front);box(3.15,8.8,.18,-1.3,4.4,6.1,plaster,front);box(.6,8.8,.18,5.8,4.4,6.1,plaster,front);
    box(5.1,2.5,.18,2.85,1.25,6.1,plaster,front);box(5.1,2.2,.18,2.85,7.7,6.1,plaster,front);box(3,1.7,.18,-4.38,7.95,6.1,plaster,front);
    // Removable wall caps keep the plan readable in the dollhouse view.
    const frontLow=new T.Group();model.add(frontLow);box(3.15,.65,.18,-1.3,.325,6.1,plaster,frontLow);box(5.1,.65,.18,2.85,.325,6.1,plaster,frontLow);
    // Paired sliding sashes, recessed glass, gaskets and a projecting sill.
    const frame=mat('#e8e6dc',.37),gasket=mat('#615d58',.67);
    const windowAssembly=new T.Group();model.add(windowAssembly);
    for(const y of [2.54,6.56])box(5.18,.125,.27,2.85,y,6.065,frame,windowAssembly,.009);
    for(const x of [.33,5.37])box(.124,3.94,.27,x,4.55,6.065,frame,windowAssembly,.008);
    for(const side of [-1,1]){
      const x=2.85+side*1.222,z=6.06+side*.049;
      for(const sx of [-1,1]){
        box(.087,3.946,.084,x+sx*1.188,4.55,z,frame,windowAssembly,.007);
        box(.022,3.78,.041,x+sx*1.138,4.55,z,gasket,windowAssembly,.004);
      }
      for(const sy of [-1,1]){
        box(2.31,.099,.084,x,4.55+sy*1.916,z,frame,windowAssembly,.006);
        box(2.28,.021,.04,x,4.55+sy*1.859,z,gasket,windowAssembly,.004);
      }
      box(2.28,3.74,.018,x,4.55,z,glass,windowAssembly).castShadow=false;
      box(.068,.38,.067,2.85+side*.047,4.46,z-.063,metal,windowAssembly,.016);
      box(.043,.27,.12,2.85+side*.052,4.49,z-.115,chrome,windowAssembly,.015);
    }
    box(5.47,.104,.52,2.85,2.465,5.975,cream,windowAssembly,.018);
    box(5.23,.105,.285,2.85,2.37,6.01,frame,windowAssembly,.012);
    const curtains=new T.Group();model.add(curtains);const curtainDrapes=[];
    const rod=cylinder(.035,5.8,2.85,7,5.65,metal,curtains);rod.rotation.z=Math.PI/2;
    for(const side of [-1,1]){
      const g=new T.PlaneGeometry(.72,6.5,54,40),pos=g.attributes.position;
      const shade=[];
      for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),y=pos.getY(i),t=(3.25-y)/6.5;
        const a=x*44+.76*Math.sin(y*.89+x*4)+.16*Math.cos(y*1.71);
        pos.setXYZ(i,x*(1+.42*t)+side*.035*t,y+.035*Math.cos(a)*t*t,
          Math.sin(a)*(.069+.041*t)+.015*Math.sin(a*2)+.033*Math.cos(y*1.37));
        const tone=.84+.135*Math.sin(-a)+.08*t;
        shade.push(tone,tone,tone);
      }
      g.setAttribute('color',new T.Float32BufferAttribute(shade,3));g.computeVertexNormals();
      const curtainMat=linen.clone();curtainMat.side=T.DoubleSide;curtainMat.vertexColors=true;
      const drape=new T.Mesh(g,curtainMat);drape.position.set(2.85+side*2.65,3.68,5.63);drape.userData.side=side;
      curtainDrapes.push(drape);drape.castShadow=true;drape.receiveShadow=true;curtains.add(drape);
      for(let i=0;i<6;i++){
        const ring=new T.Mesh(new T.TorusGeometry(.058,.012,6,16),chrome);
        ring.rotation.y=Math.PI/2;ring.position.set(-.31+i*.124,3.31,.02);drape.add(ring);
      }
    }
    const door=new T.Group();door.position.set(-5.85,0,6);door.rotation.y=1.1;model.add(door);
    box(2.94,6.94,.124,1.47,3.54,0,oak,door,.015);
    const insetOak=oak.clone();insetOak.color.set('#e8d4bc');
    for(const side of [-1,1]){
      for(const [y,h] of [[1.67,2.45],[5.04,3.12]]){
        box(2.32,h,.025,1.47,y,.069*side,insetOak,door,.012);
        for(const end of [-1,1]){
          box(.068,h+.086,.051,1.47+end*1.17,y,.09*side,oak,door,.015);
          box(2.33,.068,.051,1.47,y+end*(h/2+.008),.09*side,oak,door,.015);
        }
      }
      box(.165,.6,.036,2.68,3.37,.075*side,metal,door,.012);
      for(const y of [3.21,3.54])cylinder(.058,.075,2.68,y,side*.13,chrome,door).rotation.x=Math.PI/2;
      box(.435,.067,.079,2.51,3.54,side*.185,chrome,door,.024);
      box(.014,.064,.014,2.68,3.21,side*.17,graphite,door,.004);
    }
    for(const y of [.76,3.54,6.31])cylinder(.037,.26,.018,y,0,chrome,door);
    for(const x of [-5.9,-2.88])box(.13,7.1,.24,x,3.55,6.08,oakEdge,front,.01);
    box(3.15,.13,.24,-4.39,7.1,6.08,oakEdge,front,.01);
    box(2.95,.04,.35,-4.38,.035,6,oakEdge);
    // Compact wardrobe fits the solid wall between door and window.
    const wardrobe=new T.Group();wardrobe.name='wardrobe-between-door-and-window';model.add(wardrobe);
    const cupboardFace=mat('#c4bbaa',.74);
    box(2.62,.16,1.62,-1.3,.08,5.05,graphite,wardrobe,.015);
    // Hollow carcass with a hanging side and a shelved side, visible when the doors open.
    const wardrobeLining=mat('#e9e1d2',.8);
    for(const x of [-2.67,.07])box(.06,7.1,1.8,x,3.65,5.05,oak,wardrobe,.01);
    box(2.8,7.1,.06,-1.3,3.65,5.92,wardrobeLining,wardrobe);
    box(2.74,.06,1.74,-1.3,7.17,5.05,oak,wardrobe);box(2.74,.06,1.74,-1.3,.16,5.05,oak,wardrobe);
    box(.05,7,1.7,-1.3,3.65,5.08,wardrobeLining,wardrobe);
    for(const y of [1.5,2.95,4.4,5.85])box(1.3,.05,1.68,-.6,y,5.08,wardrobeLining,wardrobe);
    const rail=cylinder(.022,1.3,-1.99,6.45,5.05,chrome,wardrobe);rail.rotation.z=Math.PI/2;
    const clothColors=['#3d4a5c','#c9c2b4','#7d3b35','#2a2f33','#8a9a8c','#d8cfc0','#4f5f73'];
    clothColors.forEach((color,i)=>{const x=-2.55+i*.175;cylinder(.008,.25,x,6.35,5.05,chrome,wardrobe).rotation.z=.6;const shirt=box(.06,2.4+((i*37)%5)*.12,1.15,x,5.15-((i*37)%5)*.06,5.05,mat(color,.92),wardrobe,.02);shirt.rotation.x=(i%2?.015:-.015);});
    [[1.58,['#d9d2c5','#3c4553']],[3.03,['#7a8b7d','#c8b8a0']],[4.48,['#2f3439','#b9a48d']],[5.93,['#e6e0d6']]].forEach(([y,cols])=>cols.forEach((c,j)=>{for(let k=0;k<3;k++)box(.52,.11,.9,-.92+j*.62,y+.08+k*.115,5.15,mat(c,.95),wardrobe,.03);}));
    const wardrobeLight=new T.PointLight('#fff1d8',0,3.5,2);wardrobeLight.position.set(-1.3,6.9,4.7);wardrobe.add(wardrobeLight);
    box(2.6,.02,.05,-1.3,7.12,4.35,new T.MeshStandardMaterial({color:'#fff3dc',emissive:'#ffdca5',emissiveIntensity:0}),wardrobe).userData.wardrobeStrip=true;
    // Two hinged doors: hinges on the outer edges, handles meeting at the centre.
    const wardrobeDoors=[[-2.67,-1.9925,-1.39,1],[.07,-.6075,-1.21,-1]].map(([hingeX,x,handleX,dir])=>{
      const pivot=new T.Group();pivot.position.set(hingeX,0,4.115);pivot.userData.dir=dir;wardrobe.add(pivot);
      box(1.355,6.92,.065,x-hingeX,3.65,0,cupboardFace,pivot,.015);
      for(const y of [3.16,3.94])box(.039,.048,.115,handleX-hingeX,y,-.089,metal,pivot,.008);
      cylinder(.023,.89,handleX-hingeX,3.55,-.149,graphite,pivot);
      return pivot;
    });
    box(2.87,.075,1.85,-1.3,7.235,5.05,oak,wardrobe,.015);
    // Slim full-length mirror on the left wardrobe door, clear of its handle.
    box(1.16,5.88,.035,-1.9925+2.67,3.9,-.054,metal,wardrobeDoors[0],.01);
    const wardrobeMirror=createMirror(1.08,5.8,wardrobeDoors[0]);
    wardrobeMirror.name='wardrobe-full-length-live-mirror';wardrobeMirror.position.set(-1.9925+2.67,3.9,-.076);wardrobeMirror.rotation.y=Math.PI;
    contact(3.2,2.2,-1.3,5.05,.5);
    // Bedside storage under the free section of window, to the left of the bed.
    const bedside=new T.Group();bedside.name='window-bedside-drawer-lamp-charging';model.add(bedside);
    box(1.86,.12,1.34,1.55,.08,5.15,graphite,bedside,.015);
    box(2,1.48,1.5,1.55,.88,5.15,oak,bedside,.025);
    box(2.07,.09,1.57,1.55,1.665,5.15,oak,bedside,.025);
    for(const y of [.52,1.2]){
      box(1.88,.62,.055,1.55,y,4.377,cupboardFace,bedside,.014);
      box(.48,.025,.055,1.55,y+.12,4.327,graphite,bedside,.01);
    }
    contact(2.3,1.9,1.55,5.15,.5);
    // A compact warm bedside lamp, with a fabric shade.
    cylinder(.22,.045,1.98,1.73,5.25,metal,bedside);
    cylinder(.025,.46,1.98,1.98,5.25,graphite,bedside);
    const shadeMat=new T.MeshStandardMaterial({color:'#ece0c8',roughness:.94,side:T.DoubleSide,emissive:'#ffcf85',emissiveIntensity:.22});
    shadeMat.map=clothMap;
    const shade=new T.Mesh(new T.CylinderGeometry(.23,.35,.38,48,1,true),shadeMat);shade.position.set(1.98,2.3,5.25);shade.castShadow=true;bedside.add(shade);
    sphere(1.98,2.27,5.25,.075,.1,.075,led,bedside);
    for(const [radius,y] of [[.23,2.49],[.35,2.11]]){
      const rim=new T.Mesh(new T.TorusGeometry(radius,.009,6,36),cream);
      rim.rotation.x=Math.PI/2;rim.position.set(1.98,y,5.25);bedside.add(rim);
    }
    const bedsideLight=new T.PointLight('#ffdaa0',8,7,2);bedsideLight.position.set(1.98,2.22,5.25);scene.add(bedsideLight);
    // Charging outlet above cabinet, with a charger, USB port and cable to phone.
    box(.56,.32,.045,1.0,2.1,5.97,cream,bedside,.018);
    for(const x of [.84,.96])box(.024,.045,.014,x,2.12,5.939,graphite,bedside);
    box(.025,.03,.014,.9,2.19,5.939,graphite,bedside);
    box(.1,.035,.015,1.16,2.1,5.938,graphite,bedside,.008);
    box(.1,.027,.012,1.16,2.17,5.938,graphite,bedside,.006);
    box(.13,.15,.15,.9,2.08,5.86,cream,bedside,.02);
    box(.31,.028,.6,1.04,1.725,5.03,graphite,bedside,.013);
    box(.275,.006,.52,1.04,1.743,5.03,mat('#19292e',.25),bedside,.002);
    tube([[.9,2.02,5.8],[.89,1.84,5.64],[.85,1.72,5.37],[1.04,1.745,5.31]],.008,cream,bedside);
    await loader.step(43,'Assembling the workspace');
    // PU grain and pressed diamond quilting. Height and roughness vary together.
    function chairSurface(quilted){
      const size=mobileRendering?256:512,c=document.createElement('canvas');c.width=c.height=size;
      const q=c.getContext('2d'),pixels=q.createImageData(size,size);
      let seed=702;
      for(let i=0;i<size*size;i++){
        seed=seed*16807%2147483647;
        const x=i%size,y=Math.floor(i/size),step=4*Math.PI/size;
        const lift=Math.abs(Math.sin((x+y)*step)*Math.sin((x-y)*step));
        const value=(quilted?82+140*Math.sqrt(lift):183)+48*(seed/2147483647-.5);
        pixels.data[4*i]=pixels.data[4*i+1]=pixels.data[4*i+2]=value;
        pixels.data[4*i+3]=255;
      }
      q.putImageData(pixels,0,0);
      const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;return t;
    }
    const leatherGrain=chairSurface(false),quilt=chairSurface(true);
    const leather=color=>new T.MeshStandardMaterial({color,roughness:.68,roughnessMap:leatherGrain,bumpMap:leatherGrain,bumpScale:.003});
    const chairLeather=leather('#202123'),chairAccent=leather('#802835');
    const chairInsert=new T.MeshStandardMaterial({color:'#45484a',map:quilt,roughness:.76,bumpMap:quilt,bumpScale:.023});
    const aluminium=new T.MeshStandardMaterial({color:'#ced2d3',metalness:.86,roughness:.32});
    const deskBlack=mat('#111417',.58),deskRubber=mat('#25282a',.88);
    // Five-foot oak desk. The edge band, stretcher and drawer pulls catch glancing light.
    box(2.5,.145,5,4.7,2.5125,-3.45,oak,model,.021);
    box(2.465,.03,4.965,4.7,2.433,-3.45,oakEdge,model,.009);
    for(const z of [-5.65,-1.25]){
      for(const x of [3.65,5.75]){
        box(.14,2.32,.14,x,1.262,z,oakEdge,model,.012);
        box(.125,.083,.125,x,.067,z,deskRubber,model,.009);
      }
      box(2.07,.19,.108,4.7,2.33,z,oakEdge,model,.009);
    }
    box(.1,.18,4.4,5.75,2.32,-3.45,oakEdge,model,.01);
    box(.94,1.115,1.1,5.2,1.86,-1.78,oak,model,.025);
    box(.04,1.065,1.05,4.727,1.86,-1.78,deskBlack);
    for(const y of [1.51,1.86,2.21]){
      box(.06,.335,1.032,4.685,y,-1.78,oak,model,.009);
      for(const z of [-1.96,-1.6])box(.05,.026,.024,4.634,y+.043,z,metal);
      box(.023,.03,.42,4.602,y+.043,-1.78,aluminium,model,.006);
    }
    // Short-range occlusion under desk accessories also works on GPUs without SSAO.
    const deskContacts=[[5.31,-4.05,.94,1.12],[3.95,-5.5,.72,.72],[5.55,-5.68,.79,.72],
      [5.55,-2.51,.79,.72],[4.85,-1.73,1.12,1.44],[4.2,-3.72,.84,1.89,2.607],
      [4.22,-2.65,.57,.39,2.607],[4.94,-3.68,.55,2.12]];
    // Reference-style curved monitor with a round base and cylindrical neck.
    cylinder(.337,.018,5.31,2.595,-4.05,deskRubber);
    const monitorBase=cylinder(.385,.032,5.31,2.618,-4.05,graphite);monitorBase.scale.x=.88;
    cylinder(.11,.009,5.31,2.635,-4.05,metal);
    tube([[5.31,2.64,-4.05],[5.37,2.9,-4.05],[5.49,3.37,-4.05]],.058,graphite);
    cylinder(.075,.038,5.31,2.658,-4.05,deskBlack);
    sphere(5.49,3.38,-4.05,.082,.114,.12,metal);
    const monitorPivot=new T.Group();monitorPivot.name='curved-monitor-angled-sideways-with-backward-tilt';
    monitorPivot.position.set(5.45,3.65,-4.05);monitorPivot.rotation.set(0,Math.PI/12,-Math.PI/18);model.add(monitorPivot);
    const curvedPanel=new T.Group();curvedPanel.rotation.y=-Math.PI/2;monitorPivot.add(curvedPanel);
    const monitorRadius=4.5;
    function bendMonitorGeometry(geometry){
      const positions=geometry.attributes.position;
      for(let i=0;i<positions.count;i++){
        const x=positions.getX(i);
        positions.setZ(i,positions.getZ(i)+monitorRadius-Math.sqrt(monitorRadius*monitorRadius-x*x));
      }
      positions.needsUpdate=true;geometry.computeVertexNormals();return geometry;
    }
    const monitorShell=new T.Mesh(bendMonitorGeometry(new T.BoxGeometry(2.3,1.33,.065,48,1,1)),deskBlack);
    monitorShell.castShadow=true;monitorShell.receiveShadow=true;curvedPanel.add(monitorShell);
    const chin=new T.Mesh(bendMonitorGeometry(new T.BoxGeometry(2.295,.058,.015,48,1,1)),graphite);
    chin.position.set(0,-.635,.038);curvedPanel.add(chin);
    box(.125,.59,.87,.083,-.085,0,graphite,monitorPivot,.033);
    // Asymmetric monitor light bar clipped on top, lighting the keyboard area.
    const lightBarGlow=new T.MeshStandardMaterial({color:'#fff6e8',emissive:'#ffe9c8',emissiveIntensity:0});
    const lightBar=cylinder(.03,1.1,0,.711,.065,graphite,curvedPanel);lightBar.rotation.z=Math.PI/2;
    for(const x of [-.547,.547])cylinder(.031,.012,x,.711,.065,metal,curvedPanel).rotation.z=Math.PI/2;
    box(1.04,.009,.028,0,.683,.069,lightBarGlow,curvedPanel);
    box(.12,.057,.14,0,.681,-.03,graphite,curvedPanel,.012);
    const deskLight=new T.SpotLight('#ffe8cc',0,6,.85,.6,2);deskLight.position.set(5.25,4.35,-4.05);deskLight.target.position.set(4.25,2.6,-3.6);model.add(deskLight,deskLight.target);
    // Low-reflectance glass over a luminous panel preserves contrast in daylight.
    const panelMaterial=map=>new T.MeshStandardMaterial({color:'#666b71',map,emissiveMap:map,
      emissive:'#ffffff',emissiveIntensity:.84,roughness:.22,envMapIntensity:.45});
    const displayCanvas=document.createElement('canvas');displayCanvas.width=1152;displayCanvas.height=648;
    const dq=displayCanvas.getContext('2d');dq.scale(1.5,1.5);
    // Original misty ridgelines for the laptop and TV thumbnails. Layers recede into haze.
    function landscape(ctx,x,y,w,h,sky,sun,ink,variant){
      ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
      const gradient=ctx.createLinearGradient(0,0,0,h*.78);
      gradient.addColorStop(0,sky);gradient.addColorStop(.75,sun);gradient.addColorStop(1,ink);
      ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
      const ox=w*(.72-variant*.13),oy=h*(.32+variant*.05);
      const halo=ctx.createRadialGradient(ox,oy,0,ox,oy,h*.64);
      halo.addColorStop(0,'#fff2d9');halo.addColorStop(.08,'#ffefbc88');halo.addColorStop(1,'#ffc97900');
      ctx.fillStyle=halo;ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#fff4db';ctx.beginPath();ctx.arc(ox,oy,h*.041,0,Math.PI*2);ctx.fill();
      let seed=534+variant;
      for(let i=0;i<8;i++){
        ctx.beginPath();ctx.moveTo(0,h);
        let crag=0;
        for(let j=0;j<=w;j++){
          seed=seed*16807%2147483647;
          crag=crag*.94+(seed/2147483647-.5)*(.6+i*.21);
          const t=j/w*6+i*4.3+variant;
          const ridge=.34+i*.074+.095*Math.cos(t)+.034*Math.sin(t*2.7)+.018*Math.cos(t*6.1);
          ctx.lineTo(j,ridge*h+crag);
        }
        ctx.lineTo(w,h);ctx.closePath();
        const haze=ctx.createLinearGradient(0,h*(.27+i*.074),0,h*(.55+i*.074));
        haze.addColorStop(0,ink);haze.addColorStop(1,i<6?sky:ink);
        ctx.globalAlpha=.29+i*.1;ctx.fillStyle=haze;ctx.fill();
      }
      ctx.restore();
    }
    landscape(dq,0,0,768,432,'#344b6c','#f9d7ad','#0e303c',0);
    dq.fillStyle='rgba(238,241,243,.25)';dq.fillRect(0,0,768,22);
    dq.fillStyle='#f6f7f7';dq.font='bold 11px sans-serif';dq.fillText('●   Finder',12,15);dq.font='10px sans-serif';dq.fillText('File    Edit    View    Go    Window    Help',84,15);dq.fillText('Wi-Fi   100%    Sat  7:50 PM',602,15);
    dq.fillStyle='rgba(227,234,236,.35)';dq.beginPath();dq.roundRect(181,374,406,49,13);dq.fill();
    const appColors=['#77b8ef','#e6e9ec','#5bb9df','#f2f1e8','#4ba674','#f2ece3','#e6a948','#2b3948','#7792a3'];
    const appGlyphs=['F','◎','↗','✉','▣','21','♪','>_','⚙'];
    for(let i=0;i<appColors.length;i++){
      const x=192+i*43;dq.fillStyle=appColors[i];dq.beginPath();dq.roundRect(x,382,34,33,8);dq.fill();
      dq.fillStyle=i===3||i===5?'#5d6368':'#fff';dq.font='bold 18px sans-serif';dq.textAlign='center';dq.fillText(appGlyphs[i],x+17,405);dq.textAlign='left';
    }
    for(const [y,label] of [[62,'Work'],[124,'Personal']]){
      dq.fillStyle='#69a9ce';dq.fillRect(697,y,30,22);dq.fillRect(697,y-4,13,6);dq.fillStyle='#f4f5f4';dq.font='10px sans-serif';dq.textAlign='center';dq.fillText(label,712,y+35);dq.textAlign='left';
    }
    const displayMap=new T.CanvasTexture(displayCanvas);displayMap.colorSpace=T.SRGBColorSpace;
    displayMap.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const screen=panelMaterial(displayMap);
    const curvedScreenGeometry=new T.PlaneGeometry(2.25,1.245,48,1);curvedScreenGeometry.translate(0,.018,.038);
    // Independent Windows-style PC desktop; the MacBook keeps its own macOS map.
    const pcDesktop=document.createElement('canvas');pcDesktop.width=1920;pcDesktop.height=1080;
    const wq=pcDesktop.getContext('2d'),wallpaper=wq.createLinearGradient(0,0,1920,1080);
    wallpaper.addColorStop(0,'#061426');wallpaper.addColorStop(.55,'#123a66');wallpaper.addColorStop(1,'#071d39');wq.fillStyle=wallpaper;wq.fillRect(0,0,1920,1080);
    // Layered blue silk folds give the PC a clearly different wallpaper.
    for(let i=0;i<19;i++){
      const ribbon=wq.createLinearGradient(300+i*12,280,1150,980);
      ribbon.addColorStop(0,'#79c8f4');ribbon.addColorStop(.25,'#2495ec');ribbon.addColorStop(.55,'#075ebd');ribbon.addColorStop(1,'#062452');
      wq.strokeStyle=ribbon;wq.lineWidth=28;wq.beginPath();wq.moveTo(450+i*19,970);
      wq.bezierCurveTo(80+i*8,600-i*9,420+i*26,95+i*8,795+i*18,315+i*12);
      wq.bezierCurveTo(1200+i*4,590,425+i*19,620,450+i*19,970);wq.stroke();
    }
    wq.textAlign='center';wq.font='20px sans-serif';
    for(const [y,label,color,glyph] of [[45,'Recycle Bin','#d8e4ed','♲'],[165,'This PC','#86c5ed','▣'],[285,'Browser','#3da8c9','e']]){
      wq.fillStyle=color;wq.beginPath();wq.roundRect(35,y,44,44,8);wq.fill();
      wq.fillStyle='#17466a';wq.font='bold 31px sans-serif';wq.fillText(glyph,57,y+33);
      wq.fillStyle='#f2f6fb';wq.font='18px sans-serif';wq.fillText(label,57,y+69);
    }
    // A normal coding window makes this look like an in-use PC workstation.
    const wx=770,wy=175,ww=1020,wh=690;
    wq.shadowColor='#0007';wq.shadowBlur=36;wq.fillStyle='#1d222a';wq.beginPath();wq.roundRect(wx,wy,ww,wh,12);wq.fill();wq.shadowBlur=0;
    wq.fillStyle='#303741';wq.fillRect(wx,wy+32,ww,40);wq.fillStyle='#272d35';wq.fillRect(wx,wy+72,210,wh-96);
    wq.textAlign='left';wq.font='20px sans-serif';wq.fillStyle='#d6dce4';wq.fillText('File   Edit   Selection   View   Go   Run   Terminal   Help',wx+22,wy+27);
    wq.textAlign='right';wq.fillText('—    □    ×',wx+ww-22,wy+27);wq.textAlign='left';
    wq.font='18px sans-serif';wq.fillStyle='#cbd2dc';wq.fillText('EXPLORER',wx+18,wy+109);
    for(const [i,label] of ['⌄ WORKSPACE','  ▾ src','      app.js','      styles.css','      index.html','  ▸ assets','  package.json'].entries())wq.fillText(label,wx+15,wy+154+i*35);
    wq.fillStyle='#1e242c';wq.fillRect(wx+210,wy+72,142,42);wq.fillStyle='#dfc68d';wq.fillText('JS  app.js   ×',wx+227,wy+100);
    wq.font='20px monospace';
    const codeLines=[['#84919e','// A quiet space to build.'],['#c586c0','import { createApp } from "./app";'],['#c9d4df',''],['#65b8ec','const workspace = {'],['#c9d4df','  theme: "dark",'],['#c9d4df','  focus: true,'],['#c9d4df','  projects: ["Home", "Studio"],'],['#65b8ec','};'],['#c9d4df',''],['#c586c0','function start() {'],['#dcc887','  return createApp(workspace);'],['#c586c0','}'],['#c9d4df',''],['#dcc887','start();']];
    codeLines.forEach(([color,line],i)=>{wq.fillStyle='#66727e';wq.textAlign='right';wq.fillText(String(i+1),wx+257,wy+152+i*32);wq.textAlign='left';wq.fillStyle=color;wq.fillText(line,wx+278,wy+152+i*32);});
    wq.fillStyle='#28668e';wq.fillRect(wx,wy+wh-24,ww,24);wq.fillStyle='#e1edf5';wq.font='16px sans-serif';wq.fillText('main     ✓  No problems',wx+18,wy+wh-7);wq.textAlign='right';wq.fillText('JavaScript    UTF-8    Ln 14, Col 1',wx+ww-16,wy+wh-7);wq.textAlign='left';
    // Full-width taskbar, centered launcher and distinct system tray.
    wq.fillStyle='rgba(17,28,43,.94)';wq.fillRect(0,1018,1920,62);
    for(let row=0;row<2;row++)for(let col=0;col<2;col++){wq.fillStyle='#5bb7fa';wq.fillRect(754+col*17,1036+row*17,14,14);}
    wq.strokeStyle='#c7d9e9';wq.lineWidth=3;wq.beginPath();wq.arc(828,1049,12,0,Math.PI*2);wq.moveTo(836,1058);wq.lineTo(846,1068);wq.stroke();
    wq.fillStyle='#e7bc58';wq.beginPath();wq.roundRect(884,1039,35,26,4);wq.fill();wq.fillRect(885,1035,15,8);
    wq.fillStyle='#47b6cf';wq.font='bold 44px sans-serif';wq.fillText('e',950,1066);
    wq.fillStyle='#469edd';wq.font='bold 35px sans-serif';wq.fillText('⋈',1021,1064);
    wq.fillStyle='#eff4f8';wq.textAlign='right';wq.font='18px sans-serif';wq.fillText('Wi-Fi    ▮▮    8:05 PM',1888,1046);wq.font='16px sans-serif';wq.fillText('21-11-2026',1888,1068);
    const pcDesktopMap=new T.CanvasTexture(pcDesktop);pcDesktopMap.colorSpace=T.SRGBColorSpace;pcDesktopMap.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const pcScreen=panelMaterial(pcDesktopMap);
    const curvedScreen=new T.Mesh(bendMonitorGeometry(curvedScreenGeometry),pcScreen);curvedPanel.add(curvedScreen);
    const brandCanvas=document.createElement('canvas');brandCanvas.width=384;brandCanvas.height=48;
    const bq=brandCanvas.getContext('2d');bq.fillStyle='#858b90';bq.font='22px sans-serif';bq.textAlign='center';bq.fillText('SAMSUNG',192,32);
    const brandTexture=new T.CanvasTexture(brandCanvas);brandTexture.colorSpace=T.SRGBColorSpace;
    const brand=new T.Mesh(new T.PlaneGeometry(.27,.034),new T.MeshStandardMaterial({map:brandTexture,transparent:true,depthWrite:false,roughness:.8}));
    brand.position.set(0,-.636,.047);curvedPanel.add(brand);
    sphere(.87,-.641,.132,.007,.004,.003,lightBarGlow,curvedPanel);
    for(let i=0;i<14;i++)box(.032,.009,.005,-.323+i*.05,-.64,-.037,metal,curvedPanel);

    // One indexed mesh per keyboard. Print legends directly into the cap UVs so
    // sloped sides, curved tops and text stay aligned even at grazing angles.
    function keyset(parent,laptop){
      const rows=[
        ['Esc','F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12',['Del',2]],
        ['`','1','2','3','4','5','6','7','8','9','0','-','=', ['Back',2]],
        [['Tab',1.5],'Q','W','E','R','T','Y','U','I','O','P','[',']',['\\',1.5]],
        [['Caps',1.75],'A','S','D','F','G','H','J','K','L',';',"'",['Enter',2.25]],
        [['Shift',2.25],'Z','X','C','V','B','N','M',',','.','/',['Shift',1.75],'↑'],
        [['Ctrl',1.25],[laptop?'⌥':'Win',1.25],[laptop?'⌘':'Alt',1.25],['',6],[laptop?'⌘':'Alt',1.25],'Fn','←','↓','→']
      ];
      if(laptop){rows[0][13]=['',2];}
      else ['','Ins','Home','End','PgUp','PgDn'].forEach((label,i)=>{if(i)rows[i].push(label);});
      const pitch=laptop?.065:.071,unitZ=laptop?.06:pitch,depth=laptop?.01:.035;
      const c=document.createElement('canvas');c.width=laptop||mobileRendering?1024:1536;c.height=c.width*3/8;
      const q=c.getContext('2d'),px=c.width/16;
      q.textAlign='center';q.textBaseline='middle';
      const pos=[],uv=[],indices=[];
      rows.forEach((row,r)=>{
        let cursor=laptop?.5:0;
        row.forEach(key=>{
          const [label,width]=Array.isArray(key)?key:[key,1];
          const center=cursor+width/2;
          const accent=!laptop&&(label==='Esc'||label==='Enter');
          const dark=laptop||label.length>1||r===5||r===0||label==='↑';
          q.fillStyle=laptop?'#191b1e':accent?'#55786d':dark?'#484f55':'#d8d9d2';
          q.fillRect((cursor-.01)*px,r*px,(width+.02)*px,px);
          q.fillStyle=dark?'#fafaf6':'#252a2c';q.font=(label.length>1?.194:.29)*px+'px sans-serif';
          q.fillText(label,center*px,(r+.5)*px);
          const offset=pos.length/3;
          const rings=laptop?[[.048,0],[.048,.8],[.079,1]]:[[.04,0],[.115,.89],[.156,1],[.28,.94]];
          rings.forEach(([inset,height],i)=>{
            const radius=.08;
            for(let corner=0;corner<4;corner++){
              const sx=corner===0||corner===3?1:-1,sz=corner<2?1:-1;
              for(let j=0;j<3;j++){
                const a=(corner+j/2)*Math.PI/2;
                const u=center+sx*(width/2-inset-radius)+Math.cos(a)*radius;
                const v=r+.5+sz*(.5-inset-radius)+Math.sin(a)*radius;
                pos.push((u-8)*pitch,(laptop?.026:.034)+height*depth,(v-3)*unitZ);
                uv.push(u/16,1-v/6);
                if(i){
                  const index=corner*3+j,f=offset+i*12+index,g=offset+i*12+(index+1)%12;
                  indices.push(f-12,f,g,g,g-12,f-12);
                }
              }
            }
          });
          const top=pos.length/3-12;
          for(let j=1;j<11;j++)indices.push(top,top+j+1,top+j);
          cursor+=width;
        });
      });
      const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      geo.setIndex(indices);geo.computeVertexNormals();
      const keys=new T.Mesh(geo,new T.MeshStandardMaterial({map,roughness:.75}));
      keys.receiveShadow=keys.castShadow=true;parent.add(keys);
    }
    // Raised aluminum laptop stand with an open, angled laptop.
    const laptopStand=new T.Group();laptopStand.name='silver-macbook-air-m2-on-raised-holder';laptopStand.position.set(4.85,2.59,-1.73);laptopStand.rotation.y=-Math.PI/2;model.add(laptopStand);
    box(.87,.035,.62,0,.025,0,metal,laptopStand,.012);
    for(const x of [-.34,.34]){
      const strut=box(.055,.4,.065,x,.235,-.03,metal,laptopStand,.01);strut.rotation.x=-.32;
      box(.065,.025,.662,x,.432,.072,metal,laptopStand,.008).rotation.x=.12;
      box(.07,.064,.027,x,.406,.411,graphite,laptopStand,.008);
    }
    const laptopBase=new T.Group();laptopBase.position.y=.47;laptopBase.rotation.x=.12;laptopStand.add(laptopBase);
    const macSilver=new T.MeshStandardMaterial({color:'#bdc2c4',metalness:.72,roughness:.38});
    const macKeys=mat('#202426',.77);
    box(1.14,.033,.8,0,0,0,macSilver,laptopBase,.009);
    box(.991,.009,.37,0,.0215,-.091,macKeys,laptopBase,.004);
    const laptopKeys=new T.Group();laptopKeys.position.z=-.091;laptopBase.add(laptopKeys);keyset(laptopKeys,true);
    box(.403,.002,.249,0,.0178,.237,metal,laptopBase);
    box(.397,.002,.243,0,.019,.237,macSilver,laptopBase);
    cylinder(.023,.002,.4225,.037,-.241,graphite,laptopBase);
    box(.94,.018,.039,0,.015,-.367,macKeys,laptopBase,.006);
    box(.15,.004,.013,0,.017,.393,metal,laptopBase,.003);
    const laptopLid=new T.Group();laptopLid.position.set(0,.015,-.35);laptopLid.rotation.x=-.35;laptopBase.add(laptopLid);
    box(1.14,.745,.025,0,.3725,0,macSilver,laptopLid,.007);
    box(1.1,.711,.008,0,.374,.018,graphite,laptopLid,.004);
    const laptopFace=new T.Mesh(new T.PlaneGeometry(1.068,.694),screen);laptopFace.position.set(0,.374,.024);laptopLid.add(laptopFace);
    box(.095,.03,.005,0,.707,.028,graphite,laptopLid,.003);
    sphere(0,.708,.033,.006,.006,.002,mat('#15232c',.2),laptopLid);
    // M2 Air port layout: magnetic charging and two USB-C ports on the left.
    box(.008,.012,.08,-.572,0,-.29,metal,laptopBase,.002);
    for(const z of [-.155,-.05])box(.008,.011,.041,-.572,0,z,macKeys,laptopBase,.002);
    const headphoneJack=cylinder(.008,.008,.572,0,-.22,macKeys,laptopBase);headphoneJack.rotation.z=Math.PI/2;
    box(.035,.018,.075,-.59,0,-.29,macSilver,laptopBase,.005);
    tube([[5.14,3.094,-2.33],[5.22,2.99,-2.37],[5.25,2.61,-2.2],[5.76,2.599,-2.07],[5.9,2.39,-2.2]],.008,cream);
    const deskMat=mat('#444949',.92);deskMat.map=clothMap;deskMat.bumpMap=clothMap;deskMat.bumpScale=.003;
    box(1.3,.018,2.25,4.15,2.596,-3.5,deskMat,model,.006);
    const deskBinding=mat('#424845',.87);
    for(const z of [-4.618,-2.382])box(1.282,.009,.012,4.15,2.603,z,deskBinding,model,.003);
    for(const x of [3.507,4.793])box(.012,.009,2.243,x,2.603,-3.5,deskBinding,model,.003);
    tube([[5.61,3.48,-4.05],[5.59,2.85,-4.03],[5.84,2.67,-4.31],[5.76,2.3,-4.4],[5.62,1.58,-5.25]],.013,graphite);
    cylinder(.108,.009,5.813,2.589,-4.32,deskRubber);
    box(.03,.32,.58,5.98,.52,-4,cream);for(const z of [-4.16,-3.86])for(const y of [.47,.56])box(.015,.025,.018,5.955,y,z,graphite);
    box(.035,.35,.35,-2.5,4,5.98,cream,front,.02);box(.015,.19,.12,-2.5,4,5.95,frame,front,.01);
    // Fold temporary construction pivots into their owner for static batching.
    function flattenPivot(pivot){
      pivot.updateMatrix();
      const parent=pivot.parent;
      for(const part of [...pivot.children]){
        part.applyMatrix4(pivot.matrix);
        parent.add(part);
      }
      parent.remove(pivot);
    }
    // A turned pencil cup with ferrules and erasers.
    cylinder(.096,.31,5.645,2.742,-2.126,graphite);
    cylinder(.085,.003,5.645,2.899,-2.126,deskBlack);
    for(let i=0;i<4;i++){
      const pencil=new T.Group();pencil.position.set(5.645+(i%2-.5)*.057,2.9,-2.126+((i>>1)-.5)*.057);
      pencil.rotation.z=(i-1.6)*.12;pencil.rotation.x=(i%2-.5)*.16;model.add(pencil);
      const length=.23+.033*(i%3);
      cylinder(.011,length,0,length*.5-.01,0,i%2?oak:deskRubber,pencil);
      cylinder(.012,.024,0,length-.005,0,aluminium,pencil);
      cylinder(.011,.02,0,length+.017,0,chairAccent,pencil);
      flattenPivot(pencil);
    }
    // Desk setup: stitched desk mat, studio headphones on a stand, bookshelf speakers and a monitor light bar.
    const headStand=new T.Group();headStand.position.set(3.95,2.585,-5.5);model.add(headStand);
    cylinder(.2,.03,0,.015,0,aluminium,headStand);cylinder(.025,1.0,0,.52,0,aluminium,headStand);
    const hook=box(.3,.05,.12,.06,1.02,0,graphite,headStand,.02);
    const band=new T.Mesh(new T.TorusGeometry(.26,.03,10,40,Math.PI),deskRubber);band.rotation.y=Math.PI/2;band.position.set(.06,.8,0);headStand.add(band);
    const bandPad=new T.Mesh(new T.TorusGeometry(.245,.022,8,30,Math.PI*.6),chairLeather);bandPad.rotation.set(0,Math.PI/2,Math.PI*.2);bandPad.position.set(.06,.8,0);headStand.add(bandPad);
    for(const z of [-.27,.27]){
      const slider=box(.069,.14,.028,.06,.784,z,metal,headStand,.009);
      slider.rotation.x=-Math.sign(z)*.08;
      const cup=cylinder(.15,.09,.06,.68,z,mat('#1b1f22',.45),headStand);cup.rotation.x=Math.PI/2;const pad=new T.Mesh(new T.TorusGeometry(.11,.045,10,30),chairLeather);pad.position.set(.06,.68,z-Math.sign(z)*.06);headStand.add(pad);const ring=new T.Mesh(new T.TorusGeometry(.15,.008,6,30),aluminium);ring.position.set(.06,.68,z+Math.sign(z)*.045);headStand.add(ring);}
    for(const z of [-5.68,-2.51]){
      const spk=new T.Group();spk.position.set(5.55,2.585,z);model.add(spk);
      box(.42,.62,.36,0,.31,0,oakEdge,spk,.03);box(.012,.6,.34,-.215,.31,0,deskRubber,spk,.02);
      cylinder(.124,.02,-.228,.218,0,deskBlack,spk).rotation.z=Math.PI/2;
      const surround=new T.Mesh(new T.TorusGeometry(.096,.014,8,28),deskRubber);
      surround.rotation.y=Math.PI/2;surround.position.set(-.238,.218,0);spk.add(surround);
      sphere(-.236,.218,0,.012,.081,.081,graphite,spk);
      sphere(-.243,.218,0,.022,.038,.038,metal,spk);
      cylinder(.059,.018,-.228,.471,0,aluminium,spk).rotation.z=Math.PI/2;
      sphere(-.237,.471,0,.022,.043,.043,deskRubber,spk);
      for(const zz of [-.1,.1])box(.05,.02,.05,0,.01,zz,graphite,spk);
      flattenPivot(spk);
    }
    // Detailed desktop PC tower at the far end of the desk; no RGB lighting.
    // All blades on a fan share one low-poly swept surface. Rotate one object
    // instead of drawing a separate sphere for each blade on every frame.
    const pcFans=[];
    function coolingFan(parent,x,y,z,radius,count,axis){
      const positions=[],indices=[];
      for(let j=0;j<count;j++){
        for(let i=0;i<=5;i++){
          const t=i/5,angle=(j+.63*t*t)*2*Math.PI/count;
          for(const side of [-1,1]){
            const a=angle+side*(.22+.16*Math.sin(t*2.8))*2*Math.PI/count;
            const r=radius*(.18+.82*t),pitch=radius*side*(.05-.025*t);
            const u=Math.cos(a)*r,v=Math.sin(a)*r;
            if(axis==='x')positions.push(pitch,u,v);
            else positions.push(u,pitch,v);
          }
          const b=positions.length/3-2;
          if(i)indices.push(b-2,b-1,b,b,b-1,b+1);
        }
      }
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
      geo.setIndex(indices);geo.computeVertexNormals();
      const rotor=new T.Mesh(geo,fanPlastic);rotor.position.set(x,y,z);rotor.userData.dynamic=true;parent.add(rotor);pcFans.push({rotor,axis});
      const hub=cylinder(radius*.245,radius*.15,x,y,z,metal,parent);
      if(axis==='x')hub.rotation.z=Math.PI/2;
    }
    const fanPlastic=mat('#444a50',.52);fanPlastic.side=T.DoubleSide;
    const pc=new T.Group();pc.name='desktop-cpu-tower';pc.position.set(4.92,.12,-5.25);model.add(pc);
    // Low riser keeps the tower off the floor at the desk's far end.
    box(1.46,.08,1.045,4.92,.065,-5.14,metal,model,.012);
    box(1.3,1.66,.75,0,.87,0,graphite,pc,.035);
    for(const x of [-.49,.49])for(const z of [-.27,.49])box(.11,.055,.1,x,.01,z,metal,pc,.008);
    const grille=mat('#171d20',.9);grille.map=meshMap;grille.bumpMap=meshMap;grille.bumpScale=.008;
    box(.025,1.43,.65,-.665,.85,0,grille,pc,.006);
    for(const y of [.48,1.14]){
      cylinder(.24,.025,-.688,y,0,deskBlack,pc).rotation.z=Math.PI/2;
      const guard=new T.Mesh(new T.TorusGeometry(.232,.018,8,40),graphite);
      guard.rotation.y=Math.PI/2;guard.position.set(-.708,y,0);pc.add(guard);
      coolingFan(pc,-.717,y,0,.216,9,'x');
      for(const dz of [-.218,.218])for(const dy of [-.218,.218])cylinder(.014,.012,-.683,y+dy,dz,metal,pc).rotation.z=Math.PI/2;
    }
    // Side window and visible motherboard, GPU, RAM and cooling hardware.
    box(1.12,1.43,.018,0,.9,.366,metal,pc,.006);
    const motherboard=mat('#26332d');box(.92,1.09,.025,.04,.98,.394,motherboard,pc);
    // Triple-fan graphics card with backplate, light bar and power leads.
    const gpuShroud=new T.MeshPhysicalMaterial({color:'#2d3236',metalness:.6,roughness:.35,clearcoat:.3});
    box(.84,.13,.2,-.03,.63,.47,gpuShroud,pc,.02);
    box(.84,.012,.2,-.03,.703,.47,metal,pc,.004);
    for(let k=0;k<7;k++)box(.8,.006,.006,-.03,.575-k*.002,.375+k*.025,metal,pc);
    for(const x of [-.33,-.03,.27]){
      const ring=new T.Mesh(new T.TorusGeometry(.105,.012,8,32),graphite);ring.rotation.x=Math.PI/2;ring.position.set(x,.562,.47);pc.add(ring);
      coolingFan(pc,x,.555,.47,.096,11,'y');
    }
    const pcGlow=new T.MeshStandardMaterial({color:'#dfe9ef',emissive:'#cfe6ff',emissiveIntensity:1.2});
    box(.5,.012,.012,-.03,.66,.572,pcGlow,pc);
    for(const z of [.43,.5])tube([[.36,.69,z],[.42,.8,z],[.44,.95,z+.02]],.012,graphite,pc);
    // Four RAM modules with light bars, an M.2 heatsink and a sleeved 24-pin cable.
    for(const x of [.27,.31,.35,.39]){box(.028,.42,.06,x,1.16,.43,graphite,pc,.004);box(.03,.03,.062,x,1.385,.43,pcGlow,pc);}
    box(.36,.025,.09,-.12,.86,.42,metal,pc,.006);
    for(let k=0;k<3;k++)tube([[.5,.95+k*.025,.42],[.46,1.05+k*.025,.46],[.42,1.1+k*.02,.44]],.011,k%2?deskRubber:graphite,pc);
    // Tower air cooler: fin stack, heat pipes and a front-mounted fan.
    for(let j=0;j<24;j++)box(.3,.006,.16,.08,1.05+j*.013,.47,metal,pc);
    const heatPipe=mat('#b87333',.35);
    for(const x of [-.02,.04,.1,.16])tube([[x,.98,.43],[x,1.02,.47],[x,1.38,.47]],.009,heatPipe,pc);
    box(.05,.312,.27,-.1,1.2,.47,graphite,pc,.02);
    coolingFan(pc,-.144,1.2,.47,.126,9,'x');
    box(.02,.18,.18,.0,1.03,.42,metal,pc,.01);
    const pcLight=new T.PointLight('#dceaff',0,1.6,2);pcLight.position.set(0,1.45,.48);pc.add(pcLight);
    box(.85,.2,.15,0,.29,.4,graphite,pc,.008);
    // A recessed side panel surrounds the card, standoffs and tinted glass.
    for(const x of [-.6,.6])box(.1,1.635,.245,x,.87,.487,graphite,pc,.014);
    for(const y of [.112,1.652])box(1.13,.13,.245,0,y,.487,graphite,pc,.008);
    const pcGlass=new T.MeshStandardMaterial({color:'#698180',transparent:true,opacity:.24,roughness:.11,metalness:.32,depthWrite:false});
    const pcWindow=new T.Mesh(new T.PlaneGeometry(1.15,1.47),pcGlass);
    pcWindow.position.set(0,.87,.612);pc.add(pcWindow);
    for(const x of [-.55,.55])for(const y of [.165,1.585])cylinder(.02,.014,x,y,.615,chrome,pc).rotation.x=Math.PI/2;
    for(let j=0;j<17;j++)box(.65,.009,.012,.18,1.708,-.23+j*.028,metal,pc);
    sphere(-.46,1.72,-.21,.045,.009,.045,chrome,pc);
    for(const z of [-.05,.12])box(.012,.025,.065,-.684,1.58,z,metal,pc,.003);
    sphere(-.687,1.6,.27,.012,.018,.018,cream,pc);
    tube([[5.58,1.55,-5.25],[5.8,1.45,-5.25],[5.81,.45,-4.7],[5.94,.5,-4]],.018,graphite);
    tube([[5.56,1.65,-5.16],[5.8,1.8,-5.2],[5.8,2.35,-4.8],[5.65,2.4,-4.2]],.012,graphite);
    // A compact 75% board, angled on two feet, with a chamfered volume dial.
    const keyboard=new T.Group();keyboard.name='detailed-75-percent-keyboard';
    keyboard.position.set(4.2,2.651,-3.72);keyboard.rotation.order='YXZ';keyboard.rotation.set(.068,-Math.PI/2,0);
    model.add(keyboard);
    box(1.208,.061,.505,0,0,0,graphite,keyboard,.018);
    box(1.185,.012,.47,0,.021,0,aluminium,keyboard,.005);
    box(1.153,.01,.45,0,.029,0,deskBlack,keyboard,.004);
    keyset(keyboard,false);
    for(const x of [-.51,.51])box(.073,.033,.056,x,-.045,-.19,deskRubber,keyboard,.006);
    cylinder(.032,.041,.533,.054,-.178,aluminium,keyboard);
    cylinder(.029,.003,.533,.076,-.178,graphite,keyboard);
    box(.004,.002,.013,.533,.078,-.199,cream,keyboard);
    box(.05,.027,.062,-.41,.004,-.267,graphite,keyboard,.005);
    tube([[4.483,2.675,-4.13],[4.65,2.623,-4.17],[4.83,2.602,-4.41],[5.37,2.598,-4.56],[5.81,2.598,-4.32]],.008,graphite);
    // The mouse narrows at the thumb, with a rolled, asymmetrical palm swell.
    const mouse=new T.Group();mouse.name='sculpted-wireless-mouse';mouse.position.set(4.22,2.606,-2.65);
    mouse.rotation.y=-Math.PI/2+.075;model.add(mouse);
    const mouseShell=mat('#d4d5ce',.52),mouseRubber=mat('#363d3d',.86);
    const mouseSections=[
      [-.196,.012,.04],[-.189,.073,.065],[-.167,.099,.077],[-.116,.109,.097],[-.052,.105,.121],
      [.025,.109,.145],[.079,.113,.142],[.134,.109,.12],[.178,.08,.074],[.193,.042,.042],[.196,.006,.021]
    ];
    function mousePoint(t,j){
      const [z,w,h]=mouseSections[j],a=Math.sin(t*Math.PI),c=Math.cos(t*Math.PI);
      const grip=Math.exp(-((z+.022)**2)/.005);
      const x=c*w*(1-.095*grip*Math.max(-c,0));
      return [x,.019+(h-.019)*Math.pow(Math.max(a,0),.51)*(1-.116*c),z];
    }
    const shellGeo=new T.PlaneGeometry(1,1,20,mouseSections.length-1);
    mouseSections.forEach((section,j)=>{
      for(let i=0;i<=20;i++)shellGeo.attributes.position.setXYZ(j*21+i,...mousePoint(1-i/20,j));
    });
    shellGeo.computeVertexNormals();
    const shell=new T.Mesh(shellGeo,mouseShell);shell.castShadow=shell.receiveShadow=true;mouse.add(shell);
    const skid=new T.Shape();skid.moveTo(mouseSections[0][1],-mouseSections[0][0]);
    for(const [z,w] of mouseSections)skid.lineTo(w,-z);
    for(const [z,w] of mouseSections.slice().reverse())skid.lineTo(-w,-z);
    skid.closePath();
    const sole=new T.Mesh(new T.ExtrudeGeometry(skid,{depth:.014,bevelThickness:.003,bevelSize:.002,bevelSegments:1}),mouseRubber);
    sole.rotation.x=-Math.PI/2;sole.position.y=.003;mouse.add(sole);
    tube([0,1,2,3,4,5].map(j=>mousePoint(.5,j)),.0017,mouseRubber,mouse);
    tube(Array.from({length:13},(_,i)=>mousePoint(i/12,5)),.0015,mouseRubber,mouse);
    const wheelSeat=box(.033,.014,.08,0,.102,-.095,mouseRubber,mouse,.006);wheelSeat.rotation.x=-.36;
    cylinder(.026,.02,0,.112,-.095,deskRubber,mouse).rotation.z=Math.PI/2;
    for(const x of [-.011,.011])cylinder(.024,.003,x,.112,-.095,metal,mouse).rotation.z=Math.PI/2;
    for(const z of [-.052,.001])box(.015,.019,.044,-.099,.052,z,mouseRubber,mouse,.006);
    box(.2,.14,1.25,4.943,2.663,-3.62,graphite,model,.025);
    box(.012,.1,1.1,4.838,2.663,-3.62,grille,model,.004);
    for(const z of [-4.09,-3.15])box(.124,.012,.09,4.946,2.589,z,deskRubber);
    box(.75,.12,3.6,5.34,2.28,-3.55,graphite,model,.015);
    for(const z of [-4.8,-3.9,-3.0])box(.05,.1,.22,5.34,2.37,z,metal);
    // Additional 43-inch TV-style display on a hinged wall bracket.
    const tvMount=new T.Group();tvMount.name='large-tilting-tv-wall-mount';tvMount.position.set(5.91,5.85,-3.55);tvMount.rotation.y=-Math.PI/2;model.add(tvMount);
    box(.72,.7,.065,0,0,0,graphite,tvMount,.012);
    for(const x of [-.25,.25])box(.055,.58,.24,x,0,.14,metal,tvMount,.006);
    const tvPivot=new T.Group();tvPivot.position.z=.43;tvMount.add(tvPivot);
    const tvBody=box(3.15,1.8,.12,0,0,0,graphite,tvPivot,.025);
    box(1.18,.65,.14,0,0,-.1,graphite,tvPivot,.025);
    const tvCanvas=document.createElement('canvas');tvCanvas.width=1280;tvCanvas.height=720;const tq=tvCanvas.getContext('2d');
    landscape(tq,0,0,1280,580,'#3b555f','#e7c9a5','#101d24',0);
    const wash=tq.createLinearGradient(0,0,870,0);
    wash.addColorStop(0,'#08131a');wash.addColorStop(1,'#08131a00');
    tq.fillStyle=wash;tq.fillRect(0,0,1280,580);
    const fade=tq.createLinearGradient(0,170,0,435);
    fade.addColorStop(0,'#10192300');fade.addColorStop(1,'#101923');
    tq.fillStyle=fade;tq.fillRect(0,0,1280,720);
    tq.fillStyle='#f3f7f9';tq.font='bold 23px sans-serif';tq.fillText('Home',60,56);tq.fillRect(60,67,60,3);
    tq.font='22px sans-serif';tq.fillText('Movies      Shows      Apps',172,56);tq.fillText('21:30',1150,56);
    tq.font='bold 16px sans-serif';tq.fillStyle='#adccd0';tq.fillText('N A T U R E    /    4 K   H D R',60,149);
    tq.font='bold 62px sans-serif';tq.fillStyle='#f4f7f6';tq.fillText('Above the mist',58,216);
    tq.font='22px sans-serif';tq.fillText('S1  E3    •    The Himalayan foothills',60,256);
    tq.beginPath();tq.roundRect(58,285,157,51,26);tq.fill();
    tq.font='bold 20px sans-serif';tq.fillStyle='#162630';tq.fillText('▶   Resume',82,318);
    tq.fillStyle='#f3f7f9';tq.font='bold 24px sans-serif';tq.fillText('Continue watching',58,397);
    const shows=[
      ['WANDER','#2d5669','#d5ece6','#1a353b'],
      ['STORIES','#775447','#ffcf8f','#321917'],
      ['AFTER HOURS','#364461','#d9a1ab','#191627']
    ];
    shows.forEach(([title,sky,sun,ink],i)=>{
      const x=58+i*394;
      tq.save();tq.beginPath();tq.roundRect(x,413,375,157,9);tq.clip();
      landscape(tq,x,413,375,157,sky,sun,ink,i+1);
      tq.fillStyle='#f4f3eb';tq.font='bold 21px sans-serif';tq.fillText(title,x+17,547);
      tq.fillStyle='#656565';tq.fillRect(x,565,375,5);tq.fillStyle='#e1e7e8';tq.fillRect(x,565,100+i*86,5);
      tq.restore();
    });
    tq.fillStyle='#dee4e3';tq.font='bold 22px sans-serif';tq.fillText('Your apps',58,613);
    ['YouTube','NETFLIX','prime video','Music','Apps'].forEach((name,i)=>{
      const x=58+i*237;
      tq.fillStyle=['#f1eeee','#0a0d12','#193b58','#3c4942','#42414e'][i];
      tq.beginPath();tq.roundRect(x,632,216,65,9);tq.fill();
      tq.fillStyle=['#222222','#ee3944','#f1f5fc','#eeefeb','#eeefeb'][i];
      tq.textAlign='center';tq.font='bold 23px sans-serif';tq.fillText(name,x+108,673);
    });
    const tvTex=new T.CanvasTexture(tvCanvas);tvTex.colorSpace=T.SRGBColorSpace;tvTex.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const tvScreen=new T.Mesh(new T.PlaneGeometry(3.087,1.736),panelMaterial(tvTex));tvScreen.position.z=.063;
    tvPivot.add(tvScreen);
    box(3.1,.013,.023,0,-.89,.053,metal,tvPivot,.004);
    box(.14,.028,.057,0,-.905,.023,deskBlack,tvPivot,.007);
    sphere(.043,-.905,.053,.006,.003,.002,cream,tvPivot);
    tube([[5.86,5.7,-3.55],[5.94,4.8,-3.55],[5.94,3.2,-4.8],[5.65,2.7,-5.25]],.013,graphite);
    // Remote with recessed navigation pad, volume rocker and channel buttons.
    const remote=new T.Group();remote.position.set(3.805,2.609,-2.196);remote.rotation.y=-Math.PI/2-.11;model.add(remote);
    box(.122,.048,.441,0,0,0,graphite,remote,.017);
    cylinder(.041,.009,0,.026,-.077,deskBlack,remote);
    cylinder(.022,.012,0,.027,-.077,metal,remote);
    cylinder(.013,.009,-.032,.025,-.175,chairAccent,remote);
    for(const x of [-.033,.033])box(.025,.009,.074,x,.026,.029,deskBlack,remote,.004);
    for(const z of [.106,.156])for(const x of [-.027,.027])box(.042,.01,.022,x,.026,z,metal,remote,.004);
    // Reachable modular switchboard beside the desk, with outlets and charging.
    const switchboard=new T.Group();switchboard.name='interactive-desk-switchboard';switchboard.position.set(5.94,3.85,-.3);switchboard.rotation.y=-Math.PI/2;model.add(switchboard);
    const boardWhite=mat('#e8e7e1',.6),boardInset=mat('#b5b9b3',.8),socketDark=mat('#353c3e',.9);
    box(1.65,.78,.055,0,0,0,metal,switchboard,.018);
    box(1.61,.74,.025,0,0,.04,boardWhite,switchboard,.01);
    const boardSwitches=[];
    for(const [i,key] of ['cove','fan','desk'].entries()){
      const x=-.5+i*.5;
      box(.24,.28,.012,x,.14,.06,boardInset,switchboard,.004);
      const rocker=box(.2,.245,.033,x,.14,.083,boardWhite,switchboard,.008);
      rocker.userData.circuit=key;boardSwitches.push(rocker);
      const indicator=box(.08,.015,.006,0,.07,.018,led,rocker);rocker.userData.indicator=indicator;
    }
    // Two three-pin sockets and separate USB-A / USB-C charging ports.
    for(const x of [-.51,0]){
      box(.37,.27,.012,x,-.215,.06,cream,switchboard,.006);
      for(const [dx,dy,w,h] of [[0,.06,.038,.053],[-.085,-.045,.03,.045],[.085,-.045,.03,.045]])box(w,h,.009,x+dx,-.215+dy,.073,socketDark,switchboard,.002);
    }
    box(.35,.27,.012,.51,-.215,.06,cream,switchboard,.006);
    box(.14,.045,.009,.51,-.17,.074,socketDark,switchboard,.002);
    box(.112,.012,.003,.51,-.18,.079,metal,switchboard);
    box(.081,.006,.003,.51,-.26,.079,boardInset,switchboard);
    box(.105,.027,.009,.51,-.26,.074,socketDark,switchboard,.003);
    for(const x of [-.76,.76]){const screw=cylinder(.013,.009,x,0,.059,metal,switchboard);screw.rotation.x=Math.PI/2;}
    const boardLabels=document.createElement('canvas');boardLabels.width=1100;boardLabels.height=520;
    const sq=boardLabels.getContext('2d');sq.textAlign='center';sq.fillStyle='#46504d';sq.font='22px sans-serif';
    ['COVE','FAN','DESK'].forEach((label,i)=>sq.fillText(label,(-.5+i*.5)/1.65*1100+550,46));
    sq.font='18px sans-serif';sq.fillText('POWER',210,295);sq.fillText('POWER',550,295);sq.fillText('USB',890,295);
    const labelMap=new T.CanvasTexture(boardLabels);labelMap.colorSpace=T.SRGBColorSpace;
    const boardText=new T.Mesh(new T.PlaneGeometry(1.65,.78),new T.MeshStandardMaterial({map:labelMap,transparent:true,depthWrite:false,roughness:.8}));boardText.position.z=.058;switchboard.add(boardText);
    // A plug and tidy lead show where the workstation connects.
    box(.226,.208,.123,-.51,-.215,.14,graphite,switchboard,.018);
    tube([[-.51,-.27,.2],[-.51,-.45,.18],[-.57,-.63,.12]],.014,graphite,switchboard);
    tube([[5.82,3.22,-.87],[5.84,2.75,-1],[5.83,2.36,-1.35],[5.8,2.34,-3.7]],.014,graphite);
    // Full racing-style gaming chair, angled gently toward the workstation.
    const chair=new T.Group();chair.name='high-back-black-red-gaming-chair';chair.position.set(2.35,0,-3.55);chair.rotation.y=.12;model.add(chair);
    
    // Class-4 gas lift: chrome piston, telescoping dust shroud and tilt mechanism.
    cylinder(.06,.5,0,1.15,0,chrome,chair);
    for(let i=0;i<4;i++)cylinder(.1+i*.012,.13,0,.86-i*.12,0,graphite,chair);
    cylinder(.15,.12,0,.42,0,aluminium,chair);
    box(.9,.12,.7,0,1.34,0,graphite,chair,.03);
    const tensionKnob=cylinder(.09,.16,.5,1.27,0,graphite,chair);tensionKnob.rotation.z=Math.PI/2;
    for(let i=0;i<10;i++){const r=box(.16,.012,.02,.5,1.27+Math.cos(i*.63)*.088,Math.sin(i*.63)*.088,metal,chair);r.rotation.x=i*.63;}
    tube([[-.2,1.32,-.35],[-.1,1.3,-.62],[.15,1.3,-.72]],.016,metal,chair);box(.16,.045,.08,.2,1.3,-.73,graphite,chair,.01);
    // Curved bucket upholstery. Each row describes the longitudinal distance,
    // center, half thickness, half width, wrap at the sides and lateral offset.
    // Skin both faces of the cushion, so the chair is finished from the doorway too.
    function chairPad(parent,profile,material,power=.52,trim=[]){
      // Ease the transitions between shoulder, waist and lumbar support.
      const rows=[profile[0]];
      for(let j=1;j<profile.length-1;j++){
        for(const neighbor of [profile[j-1],profile[j+1]]){
          rows.push(Array.from({length:6},(_,k)=>(profile[j][k]||0)*.81+(neighbor[k]||0)*.19));
        }
      }
      rows.push(profile[profile.length-1]);
      const n=mobileRendering?20:32;
      const geo=new T.PlaneGeometry(1,1,n,rows.length-1);
      const {position,uv}=geo.attributes;
      const curve=t=>Math.sign(t)*Math.pow(Math.abs(t),power);
      rows.forEach(([y,x,d,w,wrap=0,offset=0],j)=>{
        for(let i=0;i<=n;i++){
          const angle=(i/n-.5)*Math.PI*2,u=curve(Math.sin(angle)),v=curve(Math.cos(angle));
          const k=j*(n+1)+i;
          position.setXYZ(k,x+d*v+wrap*u*u,y,offset+w*u);
          uv.setXY(k,w*u,y);
        }
      });
      geo.computeVertexNormals();
      // Match normals across the closed back seam.
      const normal=geo.attributes.normal,p=new T.Vector3(),t=new T.Vector3();
      for(let k=0;k<position.count;k+=n+1){
        p.fromBufferAttribute(normal,k).add(t.fromBufferAttribute(normal,k+n)).normalize();
        normal.setXYZ(k,p.x,p.y,p.z);normal.setXYZ(k+n,p.x,p.y,p.z);
      }
      const pad=new T.Mesh(geo,material);pad.castShadow=pad.receiveShadow=true;parent.add(pad);
      // Raised welts follow the actual contour vertices, including the recline
      // and seat wrap, instead of floating over the upholstery.
      for(const [angle,width,finish,raise=0] of trim)for(const side of [-1,1]){
        const i=Math.round(n*(.5+angle*side*.5)),end=rows.length-3;
        const strip=new T.PlaneGeometry(1,1,2,end);
        for(let j=0;j<=end;j++){
          const k=(j+1)*(n+1)+i;
          t.fromBufferAttribute(position,k+1).sub(p.fromBufferAttribute(position,k-1)).normalize();
          const taper=Math.min((j+.1)*.6,(end-j+.1)*.6,1);
          const a=width*taper;
          for(let b=-1;b<=1;b++){
            p.fromBufferAttribute(normal,k).multiplyScalar((raise+.0015)*taper+(1-Math.abs(b))*a*.52);
            p.addScaledVector(t,b*a);
            strip.attributes.position.setXYZ(3*j+1+b,p.x+position.getX(k),p.y+position.getY(k),p.z+position.getZ(k));
          }
        }
        strip.computeVertexNormals();parent.add(new T.Mesh(strip,finish));
      }
      return pad;
    }
    const welt=mat('#3f2127',.6),thread=mat('#bb8389',.8);
    box(1.335,.145,1.39,0,1.44,0,graphite,chair,.063);
    const seatPad=new T.Group();seatPad.rotation.z=Math.PI/2;chair.add(seatPad);
    chairPad(seatPad,[
      [-.78,1.59,0,0],[-.768,1.59,.047,.55],[-.71,1.61,.117,.65],[-.57,1.62,.15,.7,.022],
      [-.2,1.6,.141,.735,.043],[.24,1.595,.131,.735,.061],[.635,1.61,.124,.695,.051],[.715,1.61,0,0]
    ],chairLeather,.52,[[.5,.01,welt]]);
    chairPad(seatPad,[
      [-.693,1.695,0,0],[-.61,1.729,.044,.448],[-.535,1.751,.047,.5,.01],
      [-.25,1.73,.052,.53,.023],[.15,1.703,.051,.485,.036],[.491,1.714,.044,.437,.025],[.571,1.69,0,0]
    ],chairInsert);
    for(const side of [-1,1]){
      chairPad(seatPad,[
        [-.69,1.698,0,0,0,side*.57],[-.585,1.718,.061,.079,0,side*.587],
        [-.232,1.773,.119,.124,0,side*.615],[.166,1.776,.134,.141,0,side*.61],
        [.412,1.751,.117,.124,0,side*.587],[.563,1.693,0,0,0,side*.56]
      ],chairAccent,.77,[[.176,.0035,thread]]);
    }
    flattenPivot(seatPad);
    const gamingBack=new T.Group();gamingBack.position.set(-.637,1.684,0);gamingBack.rotation.z=.122;chair.add(gamingBack);
    const jacket=chairPad(gamingBack,[
      [-.067,0,0,0],[.021,0,.09,.502,.087],[.358,.026,.119,.625,.145],
      [.733,.017,.12,.672,.116],[1.095,-.011,.119,.659,.108],[1.423,-.02,.127,.731,.11],
      [1.57,-.022,.129,.76,.122],[1.748,-.014,.134,.706,.104],[1.928,-.004,.139,.555,.067],
      [2.065,.003,.14,.445,.032],[2.33,.003,.14,.424,.032],[2.437,.005,.13,.389,.03],
      [2.487,.006,.107,.31,.023],[2.515,.006,.073,.182,.01],[2.523,0,0,0]
    ],chairLeather,.52,[[.5,.017,chairAccent],[.813,.041,chairAccent],[.813,.0035,thread,.021]]);
    chairPad(gamingBack,[
      [.081,.112,0,0],[.28,.173,.05,.423,.08],[.64,.178,.058,.476,.081],
      [.996,.143,.054,.465,.071],[1.344,.136,.055,.493,.054],[1.589,.139,.041,.495,.055],
      [1.71,.132,.027,.361,.037],[1.762,.11,0,0]
    ],chairInsert);
    for(const side of [-1,1]){
      // Side bolsters sweep in from the lumbar wings to the shoulder blades.
      chairPad(gamingBack,[
        [.167,.176,0,0,0,side*.46],[.385,.255,.105,.118,0,side*.545],
        [.681,.26,.126,.123,0,side*.581],[1.046,.209,.119,.111,0,side*.565],
        [1.389,.203,.135,.117,0,side*.61],[1.57,.216,.123,.122,0,side*.637],
        [1.718,.194,.082,.11,0,side*.588],[1.921,.118,0,0,0,side*.482]
      ],chairAccent,.77,[[.19,.0035,thread]]);
      for(const face of [-1,1]){
        const bezel=box(.055,.146,.243,face>0?.171:-.11,1.84,side*.305,graphite,gamingBack,.026);
        bezel.rotation.x=-side*.237;
        const slot=box(.032,.09,.19,face>0?.189:-.126,1.84,side*.305,deskBlack,gamingBack,.014);
        slot.rotation.x=bezel.rotation.x;
      }
      box(.032,.404,.056,.183,2.042,side*.238,deskRubber,gamingBack,.006);
    }
    // Contoured head and lumbar cushions with inset piping.
    const headrest=chairPad(gamingBack,[
      [1.885,.202,0,0],[1.937,.238,.1,.354,.02],[2.052,.251,.141,.417,.025],
      [2.171,.242,.123,.408,.023],[2.227,.219,.087,.34,.021],[2.246,.2,0,0]
    ],chairLeather,.65,[[.25,.014,chairAccent]]);
    chairPad(gamingBack,[
      [.19,.221,0,0],[.248,.284,.086,.381,.029],[.389,.312,.129,.451,.057],
      [.528,.298,.117,.447,.041],[.626,.27,.069,.374,.026],[.661,.213,0,0]
    ],chairLeather,.64,[[.25,.014,chairAccent]]);
    // Embroidered abstract emblem on the headrest.
    const emblemCanvas=document.createElement('canvas');emblemCanvas.width=256;emblemCanvas.height=128;
    {const q=emblemCanvas.getContext('2d');q.translate(128,64);q.fillStyle='#b83a46';q.strokeStyle='#e8d6d6';q.lineWidth=3;
      for(const s of [-1,1]){q.beginPath();q.moveTo(0,-8);q.lineTo(s*70,-34);q.lineTo(s*96,-30);q.lineTo(s*46,6);q.lineTo(s*8,18);q.closePath();q.fill();q.stroke();}
      q.beginPath();q.moveTo(0,-26);q.lineTo(14,6);q.lineTo(0,36);q.lineTo(-14,6);q.closePath();q.fillStyle='#e8d6d6';q.fill();}
    const emblemMap=new T.CanvasTexture(emblemCanvas);emblemMap.colorSpace=T.SRGBColorSpace;
    const emblemThread=new T.MeshStandardMaterial({map:emblemMap,alphaTest:.38,roughness:.87});
    for(const face of [-1,1]){
      // Project the embroidery onto the curved pad in local coordinates once.
      const patch=new T.PlaneGeometry(.376,.188,6,5),points=patch.attributes.position;
      patch.rotateY(face*Math.PI/2);patch.translate(0,face>0?2.074:2.266,0);
      const pad=face>0?headrest:jacket;
      const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(-face,0,0));
      for(let i=0;i<points.count;i++){
        ray.ray.origin.set(face,points.getY(i),points.getZ(i));
        const hit=ray.intersectObject(pad,false)[0];
        if(hit)points.setX(i,hit.point.x+face*.003);
      }
      patch.computeVertexNormals();gamingBack.add(new T.Mesh(patch,emblemThread));
    }
    // Adjustable arm posts, padded tops, recline hinges and height lever.
    for(const z of [-.86,.86]){
      box(.144,.086,.346,.06,1.444,z*.878,graphite,chair,.018);
      box(.134,.422,.122,.06,1.659,z,graphite,chair,.022);
      box(.103,.349,.093,.06,1.975,z,metal,chair,.013);
      box(.15,.2,.13,.06,2.13,z,graphite,chair,.015);
      box(.637,.084,.168,.104,2.228,z,graphite,chair,.031);
      box(.761,.123,.217,.11,2.302,z,chairLeather,chair,.056);
      box(.117,.033,.054,.18,2.203,z*1.1,metal,chair,.006);
      box(.163,.301,.102,-.596,1.739,z*.84,graphite,chair,.042).rotation.z=.167;
      cylinder(.105,.076,-.6,1.74,z*.899,graphite,chair).rotation.x=Math.PI/2;
      cylinder(.059,.012,-.6,1.74,z*.951,metal,chair).rotation.x=Math.PI/2;
    }
    tube([[.04,1.41,.45],[.28,1.32,.74],[.46,1.32,.8]],.018,metal,chair);
    box(.17,.045,.08,.46,1.32,.8,graphite,chair,.01);
    for(let i=0;i<5;i++){
      const a=i*Math.PI*2/5,leg=box(1.02,.1,.14,Math.cos(a)*.47,.307,Math.sin(a)*.47,aluminium,chair,.03);leg.rotation.y=-a;leg.rotation.z=-.135;
      const rib=box(.85,.05,.05,Math.cos(a)*.45,.351,Math.sin(a)*.45,aluminium,chair,.015);rib.rotation.y=-a;rib.rotation.z=-.135;
      const cap=box(.06,.11,.15,Math.cos(a)*.97,.24,Math.sin(a)*.97,graphite,chair,.02);cap.rotation.y=-a;
      const caster=new T.Group();caster.position.set(Math.cos(a)*.94,.128,Math.sin(a)*.94);caster.rotation.y=-a+.25*Math.sin(i*2.7);chair.add(caster);
      deskContacts.push([2.35+.94*Math.cos(a-.12),-3.55+.94*Math.sin(a-.12),.45,.426,.04]);
      box(.08,.12,.12,0,.07,0,metal,caster,.012);
      for(const z of [-.07,.07]){const wheel=cylinder(.1,.055,0,0,z,graphite,caster);wheel.rotation.x=Math.PI/2;const hub=cylinder(.057,.058,0,0,z,metal,caster);hub.rotation.x=Math.PI/2;}
      box(.05,.15,.17,-.04,.09,0,graphite,caster,.02);
      flattenPivot(caster);
    }

    const desktopOcclusion=new T.InstancedMesh(new T.PlaneGeometry(1,1),
      new T.MeshBasicMaterial({map:contactMap,transparent:true,opacity:.81,depthWrite:false}),deskContacts.length);
    deskContacts.forEach(([x,z,w,d,y=2.588],i)=>{
      const m=new T.Matrix4().makeRotationX(-Math.PI/2).scale(new T.Vector3(w,d,1)).setPosition(x,y,z);
      desktopOcclusion.setMatrixAt(i,m);
    });
    desktopOcclusion.renderOrder=1;desktopOcclusion.userData.noPick=true;model.add(desktopOcclusion);
    // Wall fan centered over the gap between desk end (-0.95 ft) and bed foot (-0.6 ft).
    const fanWallZ=(-.95-.6)/2;
    const fanMount=new T.Group();fanMount.name='wall-fan-mount';model.add(fanMount);
    box(.15,.8,.48,5.94,5.88,fanWallZ,cream,fanMount,.045);
    for(const y of [5.58,6.18])sphere(5.853,y,fanWallZ,.012,.025,.025,chrome,fanMount);
    tube([[5.87,5.84,fanWallZ],[5.5,5.84,fanWallZ],[5.3,6.13,fanWallZ]],.065,cream,fanMount);
    cylinder(.12,.13,5.3,6.15,fanWallZ,metal,fanMount);
    const fanYaw=new T.Group();fanYaw.name='wall-fan-oscillation';fanYaw.position.set(5.3,6.24,fanWallZ);fanYaw.rotation.y=-Math.PI/2;model.add(fanYaw);
    const fan=new T.Group();fan.name='wall-fan-head';fan.rotation.x=.16;fanYaw.add(fan);
    const motor=cylinder(.17,.36,0,0,-.2,cream,fan);motor.rotation.x=Math.PI/2;
    const wire=new T.LineBasicMaterial({color:'#928c7b'});
    for(const side of [-1,1]){
      for(let r=.15;r<.68;r+=.07){const pts=[],depth=side*.16*Math.sqrt(1-r*r/(.68*.68));for(let j=0;j<=64;j++){const a=j/64*Math.PI*2;pts.push([Math.cos(a)*r,Math.sin(a)*r,depth]);}line3(pts,wire,fan);}
      for(let j=0;j<24;j++){const a=j*Math.PI/12,pts=[];for(let k=0;k<=10;k++){const r=k*.067;pts.push([Math.cos(a)*r,Math.sin(a)*r,side*.16*Math.sqrt(Math.max(0,1-r*r/(.68*.68)))]);}line3(pts,wire,fan);}
    }
    const rim=new T.Mesh(new T.TorusGeometry(.67,.018,8,64),chrome);fan.add(rim);
    const fanRotor=new T.Group();fanRotor.name='wall-fan-blades';fan.add(fanRotor);
    const bladeMat=mat('#c1c5bd',.4);
    for(let i=0;i<3;i++){const a=i*Math.PI*2/3;const b=sphere(Math.cos(a)*.28,Math.sin(a)*.28,0,.31,.125,.025,bladeMat,fanRotor);b.rotation.z=a+.65;}
    sphere(0,0,.17,.13,.13,.065,cream,fan);
    tube([[5.96,5.55,fanWallZ],[5.97,4.4,fanWallZ],[5.97,2.2,fanWallZ],[5.97,.55,-4.1]],.012,cream);
    for(const z of [fanWallZ+.07,fanWallZ-.07]){tube([[5.8,5.68,z],[5.8,5.05,z]],.007,graphite);sphere(5.8,5.01,z,.024,.06,.024,cream);}
    // The three prints have moved from above the bed to the blank wall below the AC.
    const bedArt=new T.Group();bedArt.name='three-neutral-artworks-below-ac';bedArt.position.set(0,4.9,-5.965);model.add(bedArt);
    const bedArtReverse=[];
    function neutralPrint(index){
      const c=document.createElement('canvas');c.width=480;c.height=680;const q=c.getContext('2d');
      q.fillStyle='#eae1d3';q.fillRect(0,0,480,680);
      for(let i=0;i<17000;i++){q.fillStyle=i%2?'rgba(75,58,42,.045)':'rgba(255,255,255,.13)';q.fillRect(rand()*480,rand()*680,1,2);}
      if(index===0){
        q.fillStyle='#b49b7e';q.beginPath();q.arc(240,245,125,Math.PI,0);q.lineTo(365,575);q.lineTo(115,575);q.closePath();q.fill();
        q.strokeStyle='#3f3d37';q.lineWidth=4;
        for(let k=0;k<8;k++){q.beginPath();q.arc(240,294,104-k*11,Math.PI,0);q.lineTo(344-k*11,575);q.moveTo(136+k*11,294);q.lineTo(136+k*11,575);q.stroke();}
      }else if(index===1){
        q.fillStyle='#ac9275';q.beginPath();q.arc(305,210,80,0,Math.PI*2);q.fill();
        const colors=['#c5b39b','#9a8c79','#5d5e56'];
        for(let i=0;i<3;i++){q.fillStyle=colors[i];q.beginPath();q.moveTo(0,390+i*65);q.bezierCurveTo(130,280+i*105,300,560-i*22,480,335+i*95);q.lineTo(480,680);q.lineTo(0,680);q.closePath();q.fill();}
      }else{
        q.fillStyle='#cab8a0';q.beginPath();q.ellipse(248,345,141,217,-.15,0,Math.PI*2);q.fill();
        q.strokeStyle='#42463e';q.lineWidth=5;q.lineCap='round';q.beginPath();q.moveTo(186,575);q.bezierCurveTo(205,450,287,335,250,165);q.stroke();
        for(let i=0;i<6;i++){const y=225+i*52,x=250-(y-225)*.15;for(const side of [-1,1]){q.save();q.translate(x,y);q.rotate(side*.7);q.fillStyle=i%2?'#777b69':'#555c4e';q.beginPath();q.ellipse(side*28,-14,42,12,side*.2,0,Math.PI*2);q.fill();q.restore();}}
      }
      const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=renderer.capabilities.getMaxAnisotropy();return t;
    }
    for(let i=0;i<3;i++){
      const x=(i-1)*1.55;
      box(1.29,1.88,.065,x,0,0,graphite,bedArt,.008);
      box(1.2,1.79,.01,x,0,.039,cream,bedArt);
      const print=new T.Mesh(new T.PlaneGeometry(1.08,1.53),new T.MeshStandardMaterial({map:neutralPrint(i),roughness:.94}));print.position.set(x,0,.046);bedArt.add(print);
      const reverse=print.clone();reverse.position.z=-.036;reverse.rotation.y=Math.PI;bedArt.add(reverse);bedArtReverse.push(reverse);
    }
    await loader.step(52,'Draping fabrics');
    const residentPromise=window.createResident(T,residentData,camera,scene,contactMap,remote);
    // Soft single bed, lounge upholstery and woven rug. Texture coordinates on
    // the cloth meshes are in feet, so thread density stays constant over folds.
    let textileSeed=31;
    function textileNoise(){
      textileSeed=(Math.imul(textileSeed,1664525)+1013904223)>>>0;
      return textileSeed/4294967296-.5;
    }
    function weaveMap(tone,contrast,herringbone=false){
      const n=256,pixels=new Uint8Array(n*n*4);
      const yarn=Float32Array.from({length:n/2},textileNoise);
      for(let y=0;y<n;y++)for(let x=0;x<n;x++){
        const warp=x>>2,weft=y>>2;
        const twill=(herringbone&&warp%16>=8?-warp:warp)+weft;
        const across=(twill&3)<2;
        const fiber=(across?x:y)&3;
        const grain=(fiber===0?-.55:fiber===3?.05:.27)+yarn[across?warp:weft+64]*.55+textileNoise();
        const i=(y*n+x)*4;
        pixels[i]=pixels[i+1]=pixels[i+2]=Math.min(255,tone+contrast*grain);
        pixels[i+3]=255;
      }
      const t=new T.DataTexture(pixels,n,n);
      t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;
      t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.generateMipmaps=true;
      t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());t.needsUpdate=true;
      return t;
    }
    const neutralWeaveMap=weaveMap(180,38),beddingMap=weaveMap(245,14);
    function textile(color,map=neutralWeaveMap,bump=.009){
      return new T.MeshStandardMaterial({color,map,bumpMap:map,bumpScale:bump,roughness:.94,vertexColors:true});
    }
    // Bake small-scale contact shading, seam tension and gathers into indexed
    // surfaces once. A finer edge grid keeps rounded profiles on mobile.
    function clothMesh(parent,material){
      const vertices=[],uv=[],colors=[],indices=[];
      function vertex(x,y,z,u,v,tone){
        vertices.push(x,y,z);uv.push(u,v);colors.push(tone,tone,tone);
        return vertices.length/3-1;
      }
      function quad(a,b,c,d){indices.push(a,b,c,a,c,d);}
      function grid(nx,nz,sample,up=true){
        const start=vertices.length/3;
        for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
          const k=sample(i/nx,j/nz);
          if(i&&j){
            const a=k-nx-2;
            if(up)quad(a,k-1,k,a+1);else quad(a,a+1,k,k-1);
          }
        }
        return start;
      }
      function finish(){
        const g=new T.BufferGeometry();
        g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
        g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
        g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
        g.setIndex(indices);g.computeVertexNormals();
        vertices.length=uv.length=colors.length=indices.length=0;
        const mesh=new T.Mesh(g,material);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);
        return mesh;
      }
      return {vertex,quad,grid,finish};
    }
    // Two lofted faces taper towards a sewn perimeter. The extra rings form
    // the welt and gusset in the same draw as the cushion itself.
    function softPad(parent,material,kind,width,length,depth,phase=0){
      const pillow=kind==='pillow',mattress=kind==='mattress',seat=kind==='seat';
      const half=depth/2,rim=pillow?.035:mattress?.72:.47;
      const power=pillow?2.8:mattress?18:9;
      const resolution=pillow||mattress?(mobileRendering?14:20):(mobileRendering?12:16);
      const nx=kind==='arm'?8:resolution,nz=mattress?resolution+10:resolution;
      const cloth=clothMesh(parent,material);
      const axis=t=>.8*Math.sin((t-.5)*Math.PI)+.4*(t-.5);
      function profile(s,t){
        const u=axis(s),v=axis(t),x=u*width/2,z=v*length/2;
        const r=pillow?.065:.14;
        const a=Math.max(0,1-(width/2-Math.abs(x))/r),b=Math.max(0,1-(length/2-Math.abs(z))/r);
        const side=Math.sign(x)*a,end=Math.sign(z)*b;
        const loft=Math.sqrt((1-Math.abs(u)**power)*(1-Math.abs(v)**power));
        const ripple=Math.sin(u*14+v*7+phase+1.2*Math.cos(u*9-v*3))*.6+Math.sin(v*21+u*8-phase)*.4;
        const gather=ripple*loft*(1-loft)*4;
        const pinched=pillow?(.064*u*v+.016*ripple)*(1-loft):.003*ripple;
        const drawIn=pillow?.09:0;
        return {
          x:x*(1-drawIn*(1-v*v)*u*u)+side*r*(Math.sqrt(1-b*b/2)-1),
          z:z*(1-drawIn*(1-u*u)*v*v)+end*r*(Math.sqrt(1-a*a/2)-1),
          side,end,loft,gather,pinched,u,v
        };
      }
      function face(sign){
        return cloth.grid(nx,nz,(s,t)=>{
          const {x,z,side,end,loft,gather,pinched,u,v}=profile(s,t);
          const crown=(mattress?.008:.035)*(1-u*u)*(1-v*v);
          const y=half*(rim+(1-rim)*loft)+crown+gather*(pillow?.036:.014);
          let shade=.8+.2*loft+.13*gather;
          if(mattress)shade*=1-.59*Math.exp(-((x*x+3*(z-2.49)**2)*1.8));
          if(seat||kind==='back')shade*=1-.35*Math.exp(-(((seat?v:-v)+.82)**2)*19);
          const fold=sign<0?depth*rim:0;
          return cloth.vertex(x,pinched+sign*y,z,x+side*fold,z+end*fold,shade);
        },sign>0);
      }
      const top=face(1),bottom=face(-1),perimeter=[];
      for(let i=0;i<nx;i++)perimeter.push(i);
      for(let j=0;j<nz;j++)perimeter.push(j*(nx+1)+nx);
      for(let i=nx;i>0;i--)perimeter.push(nz*(nx+1)+i);
      for(let j=nz;j>0;j--)perimeter.push(j*(nx+1));
      let previous=perimeter.map(i=>top+i);
      function stitch(next){
        for(let i=0;i<next.length;i++){
          const j=(i+1)%next.length;
          cloth.quad(previous[i],previous[j],next[j],next[i]);
        }
        previous=next;
      }
      const welt=pillow?[[half*rim,.014,1.1]]:[[.009,.011,1.05],[.023,.001,.64],[half*rim,.017,.91]];
      for(const [drop,offset,shade] of welt)stitch(perimeter.map(i=>{
        const {x,z,side,end,pinched}=profile((i%(nx+1))/nx,Math.floor(i/(nx+1))/nz);
        return cloth.vertex(x+offset*side,pinched+half*rim-drop,z+offset*end,x+drop*side,z+drop*end,shade);
      }));
      stitch(perimeter.map(i=>bottom+i));
      return cloth.finish();
    }
    const bed=new T.Group();bed.name='simple-neutral-linen-bed';model.add(bed);
    box(3,.42,6.5,4.45,.41,2.65,oak,bed,.045);
    box(2.91,.066,6.4,4.45,.2,2.65,oakEdge,bed,.014);
    for(const x of [3.1,5.8])for(const z of [-.35,5.65])box(.16,.24,.16,x,.145,z,oakEdge,bed,.014);
    box(3,1.9,.16,4.45,1.2,5.88,oak,bed,.045);
    const mattressMat=textile('#f3eee5',beddingMap,.005);
    const pillowFabric=textile('#eee8dc',beddingMap,.005);
    const duvetMat=textile('#92a5ad');duvetMat.side=T.DoubleSide;
    softPad(bed,mattressMat,'mattress',2.92,6.3,.72).position.set(4.45,.976,2.65);
    const sleepingPillow=softPad(bed,pillowFabric,'pillow',2.22,1.19,.52,1.7);
    sleepingPillow.position.set(4.45,1.595,5.08);sleepingPillow.rotation.set(-.14,-.055,.02);

    // Unroll the duvet in cloth space. Bend it over the two exposed mattress
    // edges, then turn the upper cuff back onto the bed through a half circle.
    function clothBend(distance,radius){
      const d=Math.max(0,distance),angle=Math.min(Math.PI/2,d/radius);
      return {along:Math.min(0,distance)+radius*Math.sin(angle),
        drop:radius*(1-Math.cos(angle))+Math.max(0,d-radius*Math.PI/2),slope:Math.sin(angle)};
    }
    const duvetCloth=clothMesh(bed,duvetMat);
    const ridge=x=>Math.exp(-x*x)-.5*Math.exp(-((x-1.55)**2)*1.8);
    duvetCloth.grid(mobileRendering?44:68,mobileRendering?74:108,(s,t)=>{
      const a=3.57*s-2.095,b=6.08*t-1;
      const turn=Math.max(0,b-4.2),angle=Math.min(Math.PI,turn/.09);
      const turned=Math.max(0,turn-.09*Math.PI);
      const h=Math.min(4.2,b)+.09*Math.sin(angle)-turned;
      const side=clothBend(-a-1.26,.32),foot=clothBend(-h-.26,.39);
      const x=-1.26-side.along,z=-.26-foot.along;
      const cuff=.09*(1-Math.cos(angle))-.055*turned-.143*Math.max(0,1-(1-t)*43)**2
        -.088*Math.exp(-(((b-4.2)/.19)**2));
      const swell=Math.max(0,1-x*x/2.5)*Math.max(0,1-((z-1.65)/2.82)**4);
      const fold=.058*ridge((z-.6*x-.46+.09*Math.sin(4*x))/.16)*Math.max(0,.68-.37*x)
        +.046*ridge((z+.38*x-2.8+.1*Math.sin(x*4))/.13)*Math.max(0,.45+.48*x)
        +.039*ridge((x+.61+.25*Math.sin(z*1.78))/.15)*Math.max(0,1-z*.35)
        +.032*ridge((.73*z+.96*x-1.8+.076*Math.cos(z*5))/.097)*Math.min(1,Math.abs(x))
        +.025*ridge((z-.25*x-2.2+.085*Math.sin(6*x))/.082)*Math.max(0,-x)
        +.019*Math.sin(x*6+z*3+.75*Math.cos(z*4))+.011*Math.cos(x*3-z*8);
      const leftWave=.048*Math.sin(z*7+side.drop*3)+.024*Math.cos(z*15-side.drop);
      const footWave=.044*Math.sin(7*x+1.5*foot.drop)+.019*Math.sin(x*15);
      const shade=1+1.7*fold-.13*(side.slope+foot.slope)-.24*Math.exp(-(((b-3.61)/.082)**2))
        -.15*Math.exp(-(((Math.min(a+2.095,b+1)-.058)/.028)**2));
      // Let the surplus fabric spread around the foot instead of collapsing
      // the two hanging faces onto a single line at the corner.
      return duvetCloth.vertex(4.45+x+side.slope*leftWave-.32*side.drop*foot.slope,
        1.435+.115*swell+fold+cuff-Math.hypot(side.drop,foot.drop),
        z+foot.slope*footWave-.29*foot.drop*side.slope+(1-foot.slope)*(.038*Math.sin(3*x)+.044*x),a,b,shade);
    });
    const duvet=duvetCloth.finish();
    duvet.userData.dynamic=true;
    const duvetPos=duvet.geometry.attributes.position;
    const flatDuvet=duvetPos.array.slice(),settledDuvet=flatDuvet.slice();
    // Two broad ridges over the legs and a softer roll over the torso. Keep
    // the hem weighted at the mattress edge while the resident settles in.
    for(let i=0;i<duvetPos.count;i++){
      const x=Math.abs(duvetPos.getX(i)-4.44),z=duvetPos.getZ(i);
      const center=Math.exp(-Math.pow(x/1.06,5));
      const legs=Math.exp(-Math.pow((x-.51)/.36,2));
      const toes=Math.exp(-Math.pow((z-.11)/.49,2));
      const rise=T.MathUtils.smoothstep(z,-.65,-.12)*(1-T.MathUtils.smoothstep(z,3.74,4.38));
      const chest=T.MathUtils.smoothstep(z,1.3,2.6);
      settledDuvet[i*3+1]+=rise*(center*(.63+.455*chest)+legs*(.19+.32*toes)*(1-chest)+.26*toes*center);
      settledDuvet[i*3+2]-=rise*center*chest*.26+center*.407*(1-T.MathUtils.smoothstep(z,-.14,.41));
    }
    // Fold the duvet against the wall before the legs swing onto the bed.
    // Open it over the body only after the shoes have cleared the mattress.
    const foldedDuvet=flatDuvet.slice();
    for(let i=0;i<flatDuvet.length;i+=3){
      const u=(5.93-flatDuvet[i])/3.04,z=flatDuvet[i+2],fold=u*18+.26*Math.sin(z*4);
      foldedDuvet[i]=5.93-.435*u+.044*Math.sin(fold);
      foldedDuvet[i+1]=Math.max(flatDuvet[i+1],1.45)+.24*u+.095*Math.sin(fold+.75);
    }
    let coverAmount=0,foldAmount=0;
    function settleDuvet(amount,fold){
      if(amount===coverAmount&&fold===foldAmount)return;
      coverAmount=amount;foldAmount=fold;
      const loft=Math.sin(amount*Math.PI)*.24;
      const edgeLift=phase(amount,0,.135)*(1-phase(amount,.81,1));
      for(let i=0;i<flatDuvet.length;i+=3){
        const x=flatDuvet[i]+fold*(foldedDuvet[i]-flatDuvet[i]);
        duvetPos.array[i]=x;
        const drape=flatDuvet[i+1]+fold*(foldedDuvet[i+1]-flatDuvet[i+1])
          +amount*(settledDuvet[i+1]-flatDuvet[i+1])+loft;
        const z=flatDuvet[i+2]+(amount+edgeLift*(1-amount))*(settledDuvet[i+2]-flatDuvet[i+2]);
        // Lift the moving hem over the toes and hands as the fabric unfolds.
        const across=phase(x,3.3,3.62)*(1-phase(x,5.36,5.7));
        const along=phase(z,-.81,-.47)*(1-phase(z,3.96,4.42));
        duvetPos.array[i+1]=Math.max(drape,edgeLift*across*along*(2.67+.07*Math.cos(z*3)));
        duvetPos.array[i+2]=z;
      }
      duvetPos.needsUpdate=true;duvet.geometry.computeVertexNormals();
    }

    // Woven binding, compressed edges and uneven cotton fringe on the floor.
    const rugMaterial=textile('#ffe7c5',weaveMap(178,54,true),.022);
    const rug=clothMesh(model,rugMaterial);
    function boundEdge(t,size){
      const inset=[0,.009,.026,.05,.078,.112,.15,.19];
      const tm=Math.min(t,1-t),i=Math.round(tm*16);
      return Math.sign(t-.5)*(i===8?0:size/2-inset[i]);
    }
    rug.grid(16,16,(s,t)=>{
      const x=boundEdge(s,4.8),z=boundEdge(t,5.4);
      const d=Math.min(2.4-Math.abs(x),2.7-Math.abs(z));
      const tone=d<.014?.68:d<.04?1.16:d<.063?.83:d<.09?1.1:d<.133?.84:1;
      return rug.vertex(x-.7,.028+.042*Math.min(1,d/.022),z+1.65,x*.72,z*.72,tone);
    });
    for(const side of [-1,1])for(let i=0;i<116;i++){
      const x=-3.05+i*.041,drift=textileNoise()*.026,len=.085+textileNoise()*.066;
      rug.grid(2,2,(s,t)=>rug.vertex(x+drift*t+(s-.5)*(.029-.013*t),
        .036+.012*(1-t)+.007*Math.sin(s*Math.PI),1.65+side*(2.673+t*len),s,t,1.08+textileNoise()*.3),side>0);
    }
    rug.finish();
    // Keep the reference decor, but let the real plaster wall show between pieces.
    const animeWall=new T.Group();animeWall.name='user-reference-anime-wall';animeWall.position.set(-5.97,5.25,-1.05);animeWall.rotation.y=Math.PI/2;model.add(animeWall);
    const referenceTexture=new T.Texture();referenceTexture.colorSpace=T.SRGBColorSpace;referenceTexture.anisotropy=renderer.capabilities.getMaxAnisotropy();
    referenceTexture.repeat.set(1572/1672,1);referenceTexture.offset.set(28/1672,0);
    const referenceMat=new T.MeshStandardMaterial({map:referenceTexture,transparent:true,alphaTest:.08,roughness:.86});
    const referenceWidth=8.94,referenceHeight=referenceWidth*941/1572;
    const referenceFace=new T.Mesh(new T.PlaneGeometry(referenceWidth,referenceHeight),referenceMat);referenceFace.position.z=.03;referenceFace.castShadow=true;animeWall.add(referenceFace);
    const reverseReferenceFace=referenceFace.clone();reverseReferenceFace.position.z=-.015;reverseReferenceFace.rotation.y=Math.PI;animeWall.add(reverseReferenceFace);
    const animeReverseFaces=[reverseReferenceFace];
    // One connected L sectional: three seats along anime wall, one return at AC wall.
    const sofa=new T.Group();sofa.name='connected-l-sofa-three-plus-one';sofa.position.set(-4.65,0,-2.65);sofa.rotation.y=Math.PI/2;model.add(sofa);
    const sofaPalettes={dustyBlue:{label:'Dusty blue',color:'#92a5ad'},charcoal:{label:'Charcoal grey',color:'#55575b'},navy:{label:'Midnight navy',color:'#354658'},camel:{label:'Camel',color:'#b78a5a'},terracotta:{label:'Terracotta',color:'#aa6f5a'}};
    const sofaFabric=textile(sofaPalettes.dustyBlue.color);
    const frameWeave=neutralWeaveMap.clone();frameWeave.repeat.set(3,2);
    const sofaPiping=new T.MeshStandardMaterial({color:'#484a4e',roughness:.94,map:frameWeave,bumpMap:frameWeave,bumpScale:.008});
    function sofaSection(group,width,arm){
      const half=width/2;
      for(const x of [.25-half,half-.25])for(const z of [-.98,.98]){
        cylinder(.07,.46,x,.25,z,oakEdge,group);
      }
      box(width,.5,2.55,0,.7,0,sofaPiping,group,.106);
      box(width-.14,.055,2.41,0,.448,0,sofaPiping,group,.02);
      box(.42,1.66,2.6,arm*(half-.21),1.18,0,sofaPiping,group,.146);
      const armPad=softPad(group,sofaFabric,'arm',.43,2.54,.15);
      armPad.position.set(arm*(half-.21),1.995,0);
    }
    function sofaCushions(group,x,width,phase,corner=false){
      if(!corner){
        const pad=softPad(group,sofaFabric,'seat',width,2.025,.39,phase);
        pad.position.set(x,1.135,.224);
      }
      const backrest=softPad(group,sofaFabric,'back',width,1.34,.415,phase+.6);
      backrest.position.set(x,1.958,-.764);
      backrest.rotation.set(Math.PI/2-.15+.015*Math.cos(phase),0,.015*Math.sin(phase));
    }
    sofaSection(sofa,6.5,-1);
    box(6.3,1.58,.38,0,1.74,-1.08,sofaPiping,sofa,.12);
    sofaCushions(sofa,-1.89,1.82,1);
    sofaCushions(sofa,-.02,1.82,3);
    sofaCushions(sofa,1.766,1.666,5);
    // The corner has an uninterrupted seat junction; no arm separates the return.
    const sofaReturn=new T.Group();sofaReturn.name='integrated-one-seat-return-under-ac';sofaReturn.position.set(2,0,2.34);sofaReturn.rotation.y=-Math.PI/2;sofa.add(sofaReturn);
    sofaSection(sofaReturn,2.1,1);
    box(4.22,1.58,.38,-1.14,1.74,-1.08,sofaPiping,sofaReturn,.12);
    sofaCushions(sofaReturn,-.208,1.61,7);
    sofaCushions(sofaReturn,-1.968,1.836,9,true);

    const pillowMat=textile('#b57b62'),ivoryPillow=textile('#e4ded1');
    for(const [x,angle,material] of [[-2.07,-.23,pillowMat],[1.99,.21,ivoryPillow]]){
      const pillow=softPad(sofa,material,'pillow',.88,.86,.34,x*3);
      pillow.position.set(x,1.734,-.29);
      pillow.rotation.set(Math.PI/2-.34,-angle,x*.086);
    }
    // Keep the throw clear of the return cushion, with the pleats continuing
    // around the front rail and into the free-hanging hem.
    const throwMat=textile('#929298',neutralWeaveMap,.014);throwMat.side=T.DoubleSide;
    const blanket=clothMesh(sofa,throwMat);
    blanket.grid(mobileRendering?22:36,mobileRendering?30:46,(s,t)=>{
      const b=-.535+t*2.58;
      const turn=clothBend(b-.97,.368),z=.97+turn.along;
      const ripple=.027*Math.sin(17*s+1.6*t)+.014*Math.cos(33*s-4*t)+.009*Math.sin(51*s+6*t);
      const x=.56-.327*z+.951*(s-.5)+.024*Math.sin(4*z);
      const height=1.414-turn.drop+ripple*(1-turn.slope)-.048*Math.min(1,x*x);
      const hem=t>.975?.76:t>.94?1.34:t>.91?.78:1;
      return blanket.vertex(x,height+.04*turn.slope*Math.cos(7*s),z+ripple*turn.slope,s,b,hem+4*ripple);
    });
    blanket.finish();
    contact(3.1,7.15,-4.65,-2.65,.6);contact(2.55,3.1,-2.31,-4.65,.6);
    function isolateReferenceDecor(image){
      const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      const context=canvas.getContext('2d');
      // Coordinates follow the original 1672 × 941 reference. Each outline excludes
      // its photographed wall, while retaining the original artwork and furniture.
      const outlines=[
        [[338,18],[558,18],[558,322],[338,322]],
        [[578,18],[785,18],[785,322],[578,322]],
        [[805,18],[1013,18],[1013,322],[805,322]],
        [[1033,18],[1230,18],[1230,322],[1033,322]],
        [[1254,18],[1500,18],[1500,324],[1254,324]],
        [[82,116],[302,116],[301,503],[80,503]],
        [[80,522],[300,522],[299,850],[78,850]],
        [[1375,325],[1602,325],[1604,628],[1377,628]],
        [[1376,647],[1603,647],[1606,913],[1377,913]],
        // Sword rack, three blades and handles.
        [[687,380],[714,380],[714,680],[686,680]],
        [[1000,380],[1028,380],[1028,680],[1000,680]],
        [[530,405],[668,416],[680,405],[694,418],[1000,419],[1149,403],[1153,429],[1030,448],[694,447],[678,455],[667,442],[528,430]],
        [[544,493],[670,505],[683,493],[698,507],[1128,492],[1133,514],[1040,531],[698,535],[684,546],[674,533],[543,519]],
        [[543,582],[673,590],[682,578],[696,590],[1131,579],[1135,602],[1036,625],[696,624],[683,635],[673,622],[542,608]],
        // Shelves and close silhouettes around each figurine.
        [[339,500],[503,500],[503,523],[339,523]],
        [[419,358],[440,367],[446,391],[454,400],[460,438],[452,446],[451,475],[460,500],[403,500],[409,475],[405,450],[397,443],[402,402],[415,387],[409,371]],
        [[1190,500],[1353,500],[1353,523],[1190,523]],
        [[1267,373],[1278,374],[1282,393],[1293,407],[1300,441],[1292,446],[1298,478],[1320,498],[1233,500],[1244,481],[1200,477],[1229,450],[1240,420],[1254,407],[1256,388]],
        [[326,665],[521,665],[521,688],[326,688]],
        [[359,591],[373,586],[376,576],[392,581],[403,577],[411,587],[417,594],[415,622],[403,636],[403,657],[411,665],[369,665],[371,645],[363,628]],
        [[1159,665],[1354,665],[1354,687],[1159,687]],
        [[1200,585],[1225,579],[1240,588],[1249,608],[1244,630],[1233,638],[1242,662],[1193,665],[1199,640],[1190,626],[1192,602]],
        [[1260,605],[1275,613],[1287,597],[1301,606],[1329,596],[1334,614],[1340,630],[1334,652],[1322,664],[1272,665],[1263,646]],
      ];
      for(const points of outlines){
        context.save();context.beginPath();points.forEach(([x,y],i)=>i?context.lineTo(x,y):context.moveTo(x,y));context.closePath();context.clip();context.drawImage(image,0,0);context.restore();
      }
      // Thin black line-art emblems need their wall-colored interiors transparent.
      for(const [x,y,w,h] of [[425,591,78,75],[743,693,216,188]]){
        const source=document.createElement('canvas');source.width=w;source.height=h;
        const q=source.getContext('2d');q.drawImage(image,x,y,w,h,0,0,w,h);
        const pixels=q.getImageData(0,0,w,h);
        for(let i=0;i<pixels.data.length;i+=4){
          const [r,g,b]=pixels.data.slice(i,i+3);
          const darkInk=Math.max(0,Math.min(1,(135-Math.max(r,g,b))/45));
          const mascotColor=x===425?Math.max(
            Math.max(0,Math.min(1,(Math.min(r-205,g-180,b-155))/15)),
            r>180&&g>110&&b<90?1:0
          ):0;
          pixels.data[i+3]=Math.round(255*Math.max(darkInk,mascotColor));
        }
        q.putImageData(pixels,0,0);context.drawImage(source,x,y);
      }
      return canvas;
    }
    referenceTexture.image=isolateReferenceDecor(artwork);
    referenceTexture.needsUpdate=true;
    await loader.step(60,'Building the rest of the floor');
    // Split-AC indoor unit: curved glossy shell, top intake grille, front seam, outlet with vane and swinging louvers.
    const acPlastic=new T.MeshPhysicalMaterial({color:'#f3f2ee',roughness:.32,clearcoat:.7,clearcoatRoughness:.18});
    const acProfile=new T.Shape();
    acProfile.moveTo(0,0);acProfile.lineTo(0,.98);acProfile.lineTo(.4,.98);acProfile.quadraticCurveTo(.72,.97,.75,.7);
    acProfile.lineTo(.77,.36);acProfile.quadraticCurveTo(.77,.2,.64,.17);acProfile.lineTo(.6,.17);acProfile.lineTo(.6,.06);acProfile.quadraticCurveTo(.5,0,.36,0);acProfile.closePath();
    const acBody=new T.Mesh(new T.ExtrudeGeometry(acProfile,{depth:3.08,bevelEnabled:true,bevelThickness:.03,bevelSize:.03,bevelSegments:4,curveSegments:16}),acPlastic);
    acBody.rotation.y=-Math.PI/2;acBody.position.set(1.54,6.62,-6.0);acBody.castShadow=true;acBody.receiveShadow=true;back.add(acBody);
    for(const x of [-1.57,1.57])box(.04,.9,.66,x,7.1,-5.66,mat('#dcdad4',.4),back,.03);
    const acSlot=mat('#3b4144',.6);
    for(let i=0;i<34;i++)box(.035,.012,.3,-1.32+i*.08,7.615,-5.75,acSlot,back,.004);
    box(3.02,.008,.01,0,7.36,-5.205,mat('#d6d4cf',.4),back);
    const acOutlet=mat('#1f2427',.7);box(2.86,.1,.12,0,6.73,-5.43,acOutlet,back,.02);
    const acLouvers=[];
    for(let i=0;i<16;i++){const l=new T.Group();l.position.set(-1.3+i*.173,6.73,-5.43);back.add(l);box(.012,.085,.1,0,0,0,mat('#c9c8c3',.5),l);acLouvers.push(l);}
    const acLedMat=new T.MeshStandardMaterial({color:'#2a3a33',emissive:'#4dff9a',emissiveIntensity:0});
    box(.5,.14,.01,.95,7.0,-5.198,mat('#14191b',.25),back,.02);
    const acIr=sphere(1.32,7.0,-5.196,.03,.03,.015,mat('#26292b',.2),back);
    box(.03,.03,.012,1.25,6.93,-5.198,acLedMat,back);
    // Insulated refrigerant pipes and drain leave through the wall behind the right end.
    tube([[1.5,6.75,-5.95],[1.75,6.7,-5.98],[1.95,6.68,-6.0]],.045,mat('#e8e6e0',.85),back);
    tube([[1.45,6.66,-5.9],[1.7,6.6,-5.98],[1.9,6.55,-6.0]],.018,mat('#d8d8d2',.6),back);
    // Motorised vane under the outlet and a small temperature readout.
    const acVane=new T.Group();acVane.position.set(0,6.68,-5.38);back.add(acVane);box(2.84,.03,.2,0,0,.1,acPlastic,acVane,.012);
    const acDisplayCanvas=document.createElement('canvas');acDisplayCanvas.width=128;acDisplayCanvas.height=48;
    {const q=acDisplayCanvas.getContext('2d');q.fillStyle='#0b1210';q.fillRect(0,0,128,48);q.fillStyle='#8fe3ff';q.font='bold 34px sans-serif';q.textAlign='center';q.fillText('24°',64,37);}
    const acDisplayMap=new T.CanvasTexture(acDisplayCanvas);acDisplayMap.colorSpace=T.SRGBColorSpace;
    const acDisplay=new T.Mesh(new T.PlaneGeometry(.26,.1),new T.MeshBasicMaterial({map:acDisplayMap,transparent:true,opacity:0,toneMapped:false}));acDisplay.position.set(.95,7.0,-5.19);back.add(acDisplay);
    const floorExtension=window.buildFloorExtension(T,model,{box,cylinder,sphere,tube,mat,plaster,oak,cream,metal,glass,tile,chrome,createMirror,softPad,videoURL});
    const ambient=new T.HemisphereLight('#e8f2ff','#a59a87',.7);scene.add(ambient);
    const sun=new T.DirectionalLight('#fff2db',3.8);
    sun.position.set(-12,38,50);sun.target.position.set(0,0,14);
    sun.castShadow=true;sun.shadow.mapSize.set(2048,3072);
    Object.assign(sun.shadow.camera,{left:-17,right:17,top:23,bottom:-23,near:10,far:92});
    sun.shadow.normalBias=.027;sun.shadow.bias=-.00014;
    scene.add(sun,sun.target);
    // Back-room gatar-patiya structure, concealed beneath a simple PVC finish.
    // Dimensions and orientation are a visual assumption, not a structural plan.
    const ceiling=new T.Group();ceiling.name='back-room-pvc-ceiling';model.add(ceiling);
    const beamMat=mat('#2c3035',.57),slabMat=mat('#c0bbae',.97);slabMat.bumpMap=plasterMap;slabMat.bumpScale=.03;
    box(12.2,.12,12.2,0,8.94,0,slabMat,ceiling);
    for(let z=-5.25;z<6;z+=1.5)for(let x=-5.25;x<6;x+=1.5)box(1.475,.13,1.475,x,8.81,z,slabMat,ceiling);
    for(const z of [-4.5,-1.5,1.5,4.5]){
      box(12.1,.075,.33,0,8.65,z,beamMat,ceiling);
      box(12.1,.48,.075,0,8.375,z,beamMat,ceiling);
      box(12.1,.075,.33,0,8.1,z,beamMat,ceiling);
    }
    // Flat warm-white PVC below the lowest girder, confined to this 12 × 12 ft room.
    // Narrow tongue-and-groove joints and matching edge trim keep the finish quiet.
    const pvc=mat('#f3f0e8',.48),pvcJoint=mat('#ddd9d0',.72);
    const pvcFinish=new T.Group();pvcFinish.name='back-room-pvc-finish';ceiling.add(pvcFinish);
    box(12,.035,12,0,7.987,0,pvcJoint,pvcFinish);
    const panelWidth=12/18;
    for(let i=0;i<18;i++){
      box(panelWidth-.006,.045,12,-6+panelWidth*(i+.5),7.985,0,pvc,pvcFinish,.006);
    }
    for(const z of [-5.96,5.96])box(12,.065,.08,0,7.955,z,pvc,pvcFinish);
    for(const x of [-5.96,5.96])box(.08,.065,11.84,x,7.955,0,pvc,pvcFinish);
    // Cove lighting alone keeps the back-room PVC ceiling clean and uninterrupted.
    const ceilingGlow=new T.MeshStandardMaterial({color:'#fff0d6',emissive:'#ffdcaa',emissiveIntensity:2.4,roughness:.38});

    for(const z of [-5.8,5.8]){
      box(12,.12,.4,0,7.82,z,pvc,pvcFinish);
      box(11.2,.035,.045,0,7.88,z>0?5.575:-5.575,ceilingGlow,pvcFinish);
    }
    for(const x of [-5.8,5.8]){
      box(.4,.12,11.2,x,7.82,0,pvc,pvcFinish);
      box(.045,.035,11.2,x>0?5.575:-5.575,7.88,0,ceilingGlow,pvcFinish);
    }
    await loader.step(66,'Preparing reflections');
    // Soft reflection environment provides highlights on wood, glass and metal.
    const envScene=new T.Scene();envScene.background=new T.Color('#bcb7ac');
    const envRoom=new T.Mesh(new T.BoxGeometry(30,20,30),new T.MeshBasicMaterial({color:'#c9c6bc',side:T.BackSide}));envScene.add(envRoom);
    for(const p of [[-8,6,4],[6,7,-5],[0,10,0]]){const panel=new T.Mesh(new T.PlaneGeometry(9,6),new T.MeshBasicMaterial({color:'#fff4df',side:T.DoubleSide}));panel.position.set(...p);panel.lookAt(0,0,0);envScene.add(panel);}
    const pmrem=new T.PMREMGenerator(renderer);const envTarget=pmrem.fromScene(envScene,.015);scene.environment=envTarget.texture;
    scene.traverse(o=>{if(o.material?.isMeshStandardMaterial)o.material.envMapIntensity=.25;});
    const shadow=new T.Mesh(new T.PlaneGeometry(12.6,12.6),new T.ShadowMaterial({opacity:.12}));shadow.rotation.x=-Math.PI/2;shadow.position.y=-.41;shadow.receiveShadow=true;scene.add(shadow);
    // Depth-aware ambient occlusion and a restrained HDR glow, rendered locally.
    let renderTarget,postScene,postCamera,postMat;
    if(usePostProcessing){
    renderTarget=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:true,samples:Math.min(4,renderer.capabilities.maxSamples)});
    renderTarget.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);
    postScene=new T.Scene();postCamera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    postMat=new T.ShaderMaterial({
      uniforms:{image:{value:renderTarget.texture},depth:{value:renderTarget.depthTexture},inverseProjection:{value:camera.projectionMatrixInverse},resolution:{value:new T.Vector2(1,1)}},
      vertexShader:'varying vec2 uvOut;void main(){uvOut=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`
        uniform sampler2D image;uniform sampler2D depth;uniform mat4 inverseProjection;uniform vec2 resolution;varying vec2 uvOut;
        float grainHash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
        vec3 viewPosition(vec2 uv,float d){vec4 p=inverseProjection*vec4(uv*2.-1.,d*2.-1.,1.);return p.xyz/p.w;}
        void main(){
          vec4 base=texture2D(image,uvOut);float d=texture2D(depth,uvOut).r;float ao=0.;
          if(d<.99999&&base.a>.01){
            vec3 p=viewPosition(uvOut,d);vec3 n=normalize(cross(dFdx(p),dFdy(p)));if(dot(n,-p)<0.)n=-n;
            float radius=.64;float screenRadius=clamp(resolution.y*.27/max(.4,-p.z),5.,95.);
            for(int i=0;i<12;i++){
              float f=float(i);float a=f*2.399963;float r=(f+.5)/12.;
              vec2 uv=uvOut+vec2(cos(a),sin(a))*r*r*screenRadius/resolution;
              float sd=texture2D(depth,uv).r;
              vec3 delta=viewPosition(uv,sd)-p;
              float len=length(delta);
              ao+=max(0.,dot(n,delta/max(len,.001))-.105)*(1.-smoothstep(.04,radius,len));
            }
          }
          vec3 color=base.rgb*(1.-min(.53,ao*.16));
          float edge=length((uvOut-.5)*vec2(1.,.8));
          color*=1.-.13*smoothstep(.24,.72,edge);
          vec3 glow=vec3(0.);
          for(int i=0;i<6;i++){
            float a=float(i)*2.399963;
            vec3 c=texture2D(image,uvOut+vec2(cos(a),sin(a))*(float(i)+1.)/resolution).rgb;
            glow+=clamp(c-vec3(1.12),vec3(0.),vec3(4.));
          }
          gl_FragColor=vec4(color+glow*.013,base.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb+=(grainHash(uvOut*resolution)-.5)*.006;
        }`,depthTest:false,depthWrite:false,transparent:true
    });
    postScene.add(new T.Mesh(new T.PlaneGeometry(2,2),postMat));
    }
    // Surface realism: micro-roughness from the same procedural maps, a polished floor and live room reflections.
    oak.roughnessMap=woodMap;oak.roughness=.62;plaster.roughnessMap=plasterMap;plaster.roughness=1;
    const polishedTile=new T.MeshPhysicalMaterial({color:tile.color,map:tile.map,bumpMap:tile.bumpMap,bumpScale:tile.bumpScale,roughness:.46,roughnessMap:tile.map,clearcoat:.19,clearcoatRoughness:.26,envMapIntensity:.32});
    const glossyMaterials=new Set();
    scene.traverse(object=>{
      if(!object.isMesh||!object.material||Array.isArray(object.material))return;
      if(object.material===tile)object.material=polishedTile;
      const m=object.material;
      if(m.isMeshStandardMaterial&&(m.metalness>.5||m.roughness<.3||m.isMeshPhysicalMaterial))glossyMaterials.add(m);
    });
    let roomEnvTarget;
    function captureRoomReflections(){
      // A single low-resolution probe, filtered for each material's roughness.
      const cube=new T.WebGLCubeRenderTarget(128,{type:usePostProcessing?T.HalfFloatType:T.UnsignedByteType});
      const probe=new T.CubeCamera(.08,85,cube);
      probe.position.set(0,4.4,0);reflectionPass=true;
      try{
        probe.update(renderer,scene);
        roomEnvTarget=pmrem.fromCubemap(cube.texture);
        for(const m of glossyMaterials){m.envMap=roomEnvTarget.texture;m.envMapIntensity=m.metalness>.45?1.15:.38;}
      }finally{cube.dispose();reflectionPass=false;}
    }
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
    let fanRunning=!reducedMotion.matches,fanTime=0;
    const circuits={cove:true,desk:true};
    function restoreCircuits(saved){for(const key of Object.keys(circuits))if(typeof saved?.circuits?.[key]==='boolean')circuits[key]=saved.circuits[key];}
    restoreCircuits(roomState?.widgetState?.privateContent);
    const switchedOffScreen=mat('#0c1114',.4),tvOnMaterial=tvScreen.material;
    function toggleCircuit(key){if(key==='fan')fanRunning=!fanRunning;else circuits[key]=!circuits[key];sound?.click(key==='fan'?fanRunning:circuits[key]);draw();save();}
    let tvTilt=Number.isFinite(roomState?.widgetState?.privateContent?.tvTilt)?Math.max(0,Math.min(25,roomState.widgetState.privateContent.tvTilt)):12;
    let sofaColor=Object.hasOwn(sofaPalettes,roomState?.widgetState?.privateContent?.sofaColor)?roomState.widgetState.privateContent.sofaColor:'dustyBlue';
    let theta=-.5,phi=.99,distance=30,view='inside',insideYaw=0,insidePitch=0;
    let selectedView='inside';
    const stored=roomState?.widgetState?.privateContent;
    let lightMode=['day','night','auto'].includes(stored?.lightMode)?stored.lightMode:'day';
    if(typeof roomState?.widgetState?.privateContent?.fanRunning==='boolean')fanRunning=roomState.widgetState.privateContent.fanRunning&&!reducedMotion.matches;
    const walkPosition=new T.Vector3(0,5.25,0);let bobPhase=0,bobAmount=0;
    // Automatic day/night: wall-clock phases of 5 minutes, blended over a few seconds.
    const DAY_NIGHT_PERIOD_MS=5*60*1000,DAY_NIGHT_BLEND_S=10;
    const scheduledNight=()=>Math.floor(Date.now()/DAY_NIGHT_PERIOD_MS)%2===1;
    const isEvening=()=>lightMode==='auto'?scheduledNight():lightMode==='night';
    let evening=isEvening(),nightMix=evening?1:0;
    const mix=(day,night)=>day+(night-day)*nightMix;
    const sunDay=new T.Color('#fff1d6'),sunNight=new T.Color('#9fb2e8'),sunDusk=new T.Color('#ff9a5c'),skyDay=new T.Color('#e8f2ff'),skyNight=new T.Color('#5a6788'),skyDusk=new T.Color('#ffc59e');
    function stepDayNight(dt){
      evening=isEvening();const target=evening?1:0;
      if(nightMix===target)return false;
      const step=reducedMotion.matches?1:dt/(lightMode==='auto'?DAY_NIGHT_BLEND_S:.65);
      nightMix=target>nightMix?Math.min(target,nightMix+step):Math.max(target,nightMix-step);
      return true;
    }
    // Proximity interactions: each control offers only the action its current state allows.
    const savedInteractions=roomState?.widgetState?.privateContent?.interactions||{};
    let backTvOn=savedInteractions.backTv!==false,lampOn=savedInteractions.lamp!==false;
    let frontFanRunning=typeof savedInteractions.frontFan==='boolean'?savedInteractions.frontFan&&!reducedMotion.matches:fanRunning;
    floorExtension.setFrontLights(savedInteractions.frontLights!==false);
    if(typeof savedInteractions.frontTv==='boolean')floorExtension.setTv(savedInteractions.frontTv);
    model.updateMatrixWorld(true);
    const doors=[
      {id:'back',title:'Bedroom door',group:door,openAngle:1.1,anchor:new T.Vector3(-4.375,4.2,6.05),barrier:{x:-4.375,z:6.05,w:2.95,d:.18}},
      {id:'wc',title:'Toilet door',group:floorExtension.wcDoor,openAngle:-1.45,anchor:floorExtension.toWorld(-.075,4.2,17.2),barrier:{z:17.2,w:2.15,d:.14}},
      {id:'balcony',title:'Balcony door',group:floorExtension.balconyDoor,openAngle:-1.48,anchor:floorExtension.toWorld(0,4.2,32.2),barrier:{z:32.2,w:2.92,d:.45}}
    ].map(d=>{
      if(!Number.isFinite(d.barrier.x))d.barrier.x=d.anchor.x;
      d.open=typeof savedInteractions.doors?.[d.id]==='boolean'?savedInteractions.doors[d.id]:true;
      d.group.rotation.y=d.open?d.openAngle:0;d.barrier.active=!d.open;return d;
    });
    function insideBarrier(b){return Math.abs(walkPosition.x-b.x)<b.w/2+.2&&Math.abs(walkPosition.z-b.z)<b.d/2+.2;}
    const worldOf=object=>object.getWorldPosition(new T.Vector3());
    const sound=window.createRoomSound?window.createRoomSound():null;
    if(sound)sound.setMuted(roomState?.widgetState?.privateContent?.soundMuted===true);
    const unlockAudio=()=>sound?.unlock();
    for(const type of ['pointerdown','keydown'])window.addEventListener(type,unlockAudio,{capture:true,passive:true});
    function toggleDoor(d){
      if(d.open&&insideBarrier(d.barrier)){showToast('Step out of the doorway to close it');return false;}
      d.open=!d.open;d.barrier.active=!d.open;
      d.swing={from:d.group.rotation.y,to:d.open?d.openAngle:0,t:0,duration:reducedMotion.matches?0:(d.open?1.05:.9)};
      sound?.door(d.open);
      return true;
    }
    const easeInOut=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
    function animateDoors(dt){
      let moving=false;
      for(const d of doors){
        if(!d.swing)continue;
        d.swing.t=d.swing.duration?Math.min(1,d.swing.t+dt/d.swing.duration):1;
        d.group.rotation.y=d.swing.from+(d.swing.to-d.swing.from)*easeInOut(d.swing.t);
        if(d.swing.t>=1){if(!d.open)sound?.latch();d.swing=null;}else moving=true;
      }
      return moving;
    }
    // Physical response: lights warm up, TVs fade in, fans spin up and coast down, switches flip.
    const levels={cove:circuits.cove?1:0,lamp:lampOn?1:0,front:floorExtension.frontLightsOn()?1:0,backTv:circuits.desk&&backTvOn?1:0,frontTv:floorExtension.tvRequested()?1:0,backFan:fanRunning?1:0,frontFan:frontFanRunning?1:0,desk:circuits.desk?1:0};
    const levelRates={desk:3,cove:9,lamp:7,front:8,backTv:4,frontTv:4,backFan:.55,frontFan:.45};
    function levelTargets(){return{desk:circuits.desk?1:0,cove:circuits.cove?1:0,lamp:lampOn?1:0,front:floorExtension.frontLightsOn()?1:0,backTv:circuits.desk&&backTvOn?1:0,frontTv:floorExtension.tvRequested()?1:0,backFan:fanRunning?1:0,frontFan:frontFanRunning?1:0};}
    function animateLevels(dt){
      const targets=levelTargets();let moving=false;
      for(const key of Object.keys(levels)){
        const target=targets[key],diff=target-levels[key];
        if(Math.abs(diff)<.004||reducedMotion.matches){levels[key]=target;continue;}
        const rate=levelRates[key]*(key.endsWith('Fan')&&diff<0?.6:1);
        levels[key]+=key.endsWith('Fan')?Math.sign(diff)*Math.min(Math.abs(diff),dt*rate):diff*Math.min(1,dt*rate);
        moving=true;
      }
      for(const rocker of boardSwitches){
        const target=rocker.userData.targetX??rocker.rotation.x,diff=target-rocker.rotation.x;
        if(Math.abs(diff)>.002){rocker.rotation.x+=diff*Math.min(1,dt*22);moving=true;}else rocker.rotation.x=target;
      }
      return moving;
    }
    const fanAnchors={back:worldOf(fanYaw),front:floorExtension.toWorld(0,7.1,26.4)};
    const showerAnchor=floorExtension.toWorld(5.05,5,19.5),basinAnchor=floorExtension.toWorld(4.8,3,15),wcAnchor=floorExtension.toWorld(0,2,19),acAnchor=new T.Vector3(0,7,-5.6);
    const nearTo=(a,r=30)=>view==='inside'?1/(1+walkPosition.distanceToSquared(a)/r):.2;
    function waterLoudness(){return Math.min(1,(floorExtension.showerOn()?nearTo(showerAnchor,40):0)+(floorExtension.tapOn()?.6*nearTo(basinAnchor,20):0));}
    function airLoudness(){return movers.acVane.value*nearTo(acAnchor,60);}
    function fanLoudness(){
      const near=a=>view==='inside'?1/(1+walkPosition.distanceToSquared(a)/30):.25;
      return Math.min(1,levels.backFan*near(fanAnchors.back)+levels.frontFan*near(fanAnchors.front));
    }
    const setAllFans=on=>{fanRunning=on;frontFanRunning=on;};
        // Click-to-interact: nothing appears until a reachable object is clicked or tapped.
    const byName=name=>model.getObjectByName(name);
    let acOn=savedInteractions.ac===true;
    const easeMover=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
    function mover(initial,duration,apply){const m={value:initial?1:0,target:initial?1:0,duration,apply};apply(easeMover(m.value));return m;}
    const wardrobeStrip=[];wardrobe.traverse(o=>{if(o.userData.wardrobeStrip)wardrobeStrip.push(o);});
    const movers={
      wardrobe:mover(savedInteractions.wardrobe===true,1.1,v=>{wardrobeDoors.forEach(d=>d.rotation.y=d.userData.dir*1.85*v);wardrobeLight.intensity=v*4;wardrobeStrip.forEach(o=>o.material.emissiveIntensity=v*1.6);}),
      curtains:mover(savedInteractions.curtains===true,1.6,v=>curtainDrapes.forEach(d=>{const side=d.userData.side;d.position.x=2.85+side*(2.65-1.33*v);d.scale.x=1+2.7*v;})),
      lid:mover(savedInteractions.lid!==false,.75,v=>{floorExtension.lidPivot.rotation.x=1.72*v;}),
      seat:mover(savedInteractions.seat===true,.65,v=>{floorExtension.seatPivot.rotation.x=1.66*v;}),
      acVane:mover(acOn,1.4,v=>{acVane.rotation.x=.75*v;acLedMat.emissiveIntensity=v*1.6;acDisplay.material.opacity=v;})
    };
    function setMover(key,on){movers[key].target=on?1:0;if(reducedMotion.matches){movers[key].value=movers[key].target;movers[key].apply(movers[key].value);}}
    const isOn=key=>movers[key].target===1;
    function animateMovers(dt){
      let moving=false;
      for(const m of Object.values(movers)){
        if(m.value===m.target)continue;
        m.value=m.target>m.value?Math.min(m.target,m.value+dt/m.duration):Math.max(m.target,m.value-dt/m.duration);
        m.apply(easeMover(m.value));moving=true;
      }
      return moving;
    }
    // Each action follows the floor, a standing mark, then the actual seat.
    // Positions below are the centers of the hips, in floor coordinates.
    let pose=null,camTween=null,gesture=null,observerView=false,observerAngle=0;
    let blendCamera=null;
    function easeView(duration=.48){
      if(reducedMotion.matches)return;
      blendCamera={time:0,duration,from:camera.position.clone(),rotation:camera.quaternion.clone(),fov:camera.fov};
    }
    function interpolateView(dt){
      if(!blendCamera)return;
      const b=blendCamera;
      b.time+=dt;
      const t=T.MathUtils.smoothstep(b.time,0,b.duration);
      camera.position.lerp(b.from,1-t);camera.quaternion.slerp(b.rotation,1-t);
      camera.fov=T.MathUtils.lerp(b.fov,camera.fov,t);camera.updateProjectionMatrix();
      if(t===1)blendCamera=null;
    }
    const halfPi=Math.PI/2;
    const poseSpots={
      bed:{mark:[2.17,2.63],seat:[3.32,1.92,2.63],yaw:-halfPi,pitch:1.07,approachShot:[-4.32,4.35,2.82],shot:[-2.38,4.52,.18],focus:[4.23,1.9,2.43]},
      sofa:{mark:[-2.55,-2.35],seat:[-4.39,1.72,-2.35],yaw:halfPi,pitch:-.09,approachShot:[4.24,4.75,-2.32],shot:[1.1,3.84,.86],focus:[-4,2.68,-2.43]},
      chair:{mark:[1.37,-2.13],seat:[1.34,2.1,-3.5],yaw:0,pitch:-.15,approachShot:[-4.97,4.42,-.8],shot:[.48,4.28,2.34],focus:[2.95,2.95,-3.5]},
      frontSofa:{mark:[2.56,25.98],seat:[4.02,1.62,26.15],yaw:-halfPi,pitch:-.08,approachShot:[-4.6,4.41,26.1],shot:[-2.92,4.2,29.35],focus:[3.73,2.36,26.22]},
      wc:{mark:[0,17.96],seat:[0,1.79,18.9],yaw:Math.PI,pitch:-.16,shot:[0,4.4,15.12],focus:[0,2.8,19]}
    };
    const phase=(value,a,b)=>T.MathUtils.smoothstep(value,a,b);
    const angleMix=(a,b,w)=>a+w*Math.atan2(Math.sin(b-a),Math.cos(b-a));
    const resident=await residentPromise;
    const {hipHeight,eyeHeight}=resident, strideLength=4.62;
    const residentState={pelvis:new T.Vector3(),yaw:0,pitch:0,firstPerson:true,walk:0,sit:0,recline:0,lean:0,
      reach:0,tv:false,chair:0,grip:0,gripPoint:new T.Vector3(),still:reducedMotion.matches,floor:0};
    const seatPoint=new T.Vector3(),mark=new T.Vector3(),eye=new T.Vector3(),focus=new T.Vector3(),shot=new T.Vector3();
    const poseTools=root.querySelector('.pose-tools'),viewPerson=root.querySelector('[data-person]');
    const standButton=root.querySelector('[data-stand]'),seatTV=root.querySelector('[data-seat-tv]');
    function updateViewTools(){
      viewPerson.setAttribute('aria-pressed',String(observerView));
      viewPerson.title=observerView?'First person (V)':'Third person (V)';
      viewPerson.setAttribute('aria-label',viewPerson.title);
      poseTools.hidden=!pose||!!camTween;
      seatTV.hidden=!pose||pose.key==='wc'||pose.key==='bed';
      if(pose)standButton.textContent=pose.key==='bed'?'Get up':'Stand up';
      root.classList.toggle('seated',!!pose);
    }
    function changePerspective(){
      easeView();observerView=!observerView;observerAngle=0;closeCard();updateViewTools();draw();
    }
    viewPerson.addEventListener('click',()=>{changePerspective();viewPerson.blur();});
    standButton.addEventListener('click',()=>exitPose());
    seatTV.addEventListener('click',()=>{
      const item=pose?.key==='frontSofa'?'front-tv':'back-tv';
      triggerGesture(item,itemsById.get(item).actions()[0]);
    });
    function resetPose(){
      pose=null;camTween=null;observerAngle=0;blendCamera=null;
      if(gesture&&!gesture.done)gesture.apply();
      gesture=null;
      chair.position.set(2.35,0,-3.55);chair.rotation.y=.12;
      updateViewTools();
    }
    // A deliberate reach before the switch clicks, then return the hand to rest.
    function triggerGesture(id,action){
      if(gesture||camTween)return;
      const apply=()=>{
        if(action.run()===false)return;
        if(action.sfx==='tv')sound?.tv(action.intent==='on');
        else if(action.sfx==='click')sound?.click(action.intent==='on');
        draw();save();
      };
      if(reducedMotion.matches){apply();return;}
      gesture={t:0,duration:id.includes('tv')?1.06:.83,tv:id.includes('tv'),apply,done:false};
      closeCard();
    }
    // Prefer a direct approach. Only look for a detour if the segment would
    // cross a piece of furniture, a closed door, or a wall.
    function routeTo(spot){
      const start=walkPosition.clone();start.y=hipHeight;
      const goal=new T.Vector3(spot.mark[0],hipHeight,spot.mark[1]);
      function clear(a,b){
        const n=Math.ceil(a.distanceTo(b)/.12);
        for(let j=1;j<n;j++){
          if(blocked(T.MathUtils.lerp(a.x,b.x,j/n),T.MathUtils.lerp(a.z,b.z,j/n)))return false;
        }
        return true;
      }
      if(clear(start,goal))return new T.LineCurve3(start,goal);
      const points=goal.z<6?
        [[-3.92,1.47],[-2.51,1.52],[-.6,-2.25],[.68,-1.62],[2.13,-1.67],[1.78,1.8],[-4.1,5.17]]:
        goal.z>20?[[.14,30.51],[2.39,28.43],[2.45,26.67],[2.43,24.61],[-.64,25.25],[-1.41,26.7],[-.73,28.72]]:
        [[0,16.5],[.05,15.7]];
      const nodes=[start,...points.map(([x,z])=>new T.Vector3(x,hipHeight,z)),goal];
      const costs=nodes.map(()=>Infinity),previous=[],visited=new Set();
      costs[0]=0;
      while(visited.size<nodes.length){
        let next=-1;
        for(let i=0;i<nodes.length;i++){
          if(!visited.has(i)&&costs[i]<(next<0?Infinity:costs[next]))next=i;
        }
        if(next<0)return null;
        if(nodes[next]===goal)break;
        visited.add(next);
        for(let i=1;i<nodes.length;i++){
          if(visited.has(i))continue;
          const cost=costs[next]+nodes[next].distanceTo(nodes[i]);
          if(cost<costs[i]&&clear(nodes[next],nodes[i])){costs[i]=cost;previous[i]=next;}
        }
      }
      const path=[];
      for(let i=nodes.length-1;i!==undefined;i=previous[i])path.unshift(nodes[i]);
      return new T.CatmullRomCurve3(path,false,'catmullrom',.23);
    }
    function enterPose(key){
      if(camTween||gesture||pose?.key===key)return;
      if(pose){exitPose();return;}
      const spot=poseSpots[key];
      const route=routeTo(spot);
      if(!route){showToast('Move to the open side of the seat');return false;}
      const approach=Math.max(.65,route.getLength()/3.75+.27);
      pose={key,spot,route,originalObserver:observerView,startYaw:insideYaw,startPitch:insidePitch,progress:0,approach,
        duration:approach+(key==='bed'?3.27:key==='chair'?2.94:1.45)};
      easeView(.62);camTween={direction:1};
      observerAngle=0;
      stopMovement();walkVelocity.set(0,0);turnVelocity=0;bobAmount=0;closeCard();updateViewTools();
      root.classList.add('exploring');
    }
    function exitPose(){
      if(!pose||camTween||gesture)return;
      if(!observerView)easeView();camTween={direction:-1};closeCard();updateViewTools();
    }
    function animateCamera(dt){
      const state=residentState;
      state.reach=0;state.tv=false;
      if(gesture){
        gesture.t=Math.min(1,gesture.t+dt/gesture.duration);
        state.reach=phase(gesture.t,0,.42)*(1-phase(gesture.t,.58,1));state.tv=gesture.tv;
        if(!gesture.done&&gesture.t>=.46){gesture.done=true;gesture.apply();}
        if(gesture.t===1)gesture=null;
        draw();
      }
      if(!camTween)return false;
      const d=camTween.direction;
      const {duration,approach,key,spot,route,startYaw,startPitch}=pose;
      const was=pose.progress;
      // Rise where the character sat down. Do not walk the approach in reverse.
      const end=d<0?approach:0;
      const time=pose.progress=T.MathUtils.clamp(was+(reducedMotion.matches?duration:dt)*d,end,duration);
      // Gentle acceleration at both ends, followed by a planted turning step.
      const u=T.MathUtils.clamp(time/approach,0,1);
      const travel=u<.18?u*u/.2952:u>.82?1-(1-u)*(1-u)/.2952:(u-.09)/.82;
      const previousX=state.pelvis.x,previousZ=state.pelvis.z;
      const chairPose=key==='chair',bedPose=key==='bed';
      const t=time-approach-(chairPose ? .65 : 0);
      const turn=phase(t,-.12,.57),sit=phase(t,.48,1.31);
      const roll=chairPose?phase(t,1.4,2.26):0;
      const recline=bedPose?phase(t,1.33,2.66):0;
      const swing=bedPose?phase(t,1.27,2.14):0;
      mark.set(spot.mark[0],hipHeight,spot.mark[1]);seatPoint.set(...spot.seat);
      const tangent=route.getTangentAt(travel);
      const heading=Math.atan2(tangent.x,tangent.z);
      route.getPointAt(travel,state.pelvis).lerp(seatPoint,sit);
      state.yaw=angleMix(angleMix(startYaw,heading,phase(travel,0,.33)),spot.yaw,turn);
      state.grip=0;
      if(chairPose){
        const pull=phase(t,-.62,.13);
        chair.position.x=2.35-pull+roll;
        chair.rotation.y=.12+(-halfPi-.12)*pull*(1-roll);
        state.pelvis.x+=roll;
        // Look at the backrest while taking hold, then turn into the seat.
        const faceChair=angleMix(heading,Math.PI,phase(t,-1.15,-.57));
        state.yaw=angleMix(angleMix(startYaw,faceChair,phase(travel,0,.33)),0,turn)+roll*(halfPi+.12);
        state.grip=phase(t,-1.01,-.61)*(1-phase(t,-.25,.06));
        state.gripPoint.set(-.89,3.88,.48).applyQuaternion(chair.quaternion).add(chair.position);
      }
      if(bedPose){
        state.pelvis.x+=1.12*swing;state.pelvis.z+=.43*swing;
        state.pelvis.y+=.022*recline+.175*Math.sin(swing*Math.PI);
        state.yaw-=halfPi*swing;
      }
      state.legLift=bedPose?phase(t,1.11,1.78):0;
      state.sit=sit;state.recline=recline;state.chair=chairPose?sit:0;
      state.lean=.36*Math.sin(sit*Math.PI)-.055*recline+.145*roll+.18*state.grip;
      const speed=dt?Math.hypot(previousX-state.pelvis.x,previousZ-state.pelvis.z)/dt:0;
      const shuffle=Math.sin(turn*Math.PI)*.28;
      state.stride=d*Math.min(1.24,speed/strideLength+shuffle);
      state.walk=Math.min(1,Math.abs(state.stride)*1.2)*(1-phase(t,.02,.48));
      state.gaze=Math.sin(turn*Math.PI)*.19;
      state.floor=0;
      insideYaw=state.yaw;
      insidePitch=T.MathUtils.lerp(startPitch,bedPose?-.19:spot.pitch,turn)+recline*1.26;
      eye.set(0,eyeHeight-hipHeight,.34+state.lean).applyEuler(new T.Euler(-recline*halfPi,state.yaw,0,'YXZ'));
      walkPosition.copy(state.pelvis).add(eye);
      if((was<approach+(chairPose?1.55:.9))!==(time<approach+(chairPose?1.55:.9)))sound?.rustle();
      if(time<approach){
        const lastStep=Math.floor(bobPhase/Math.PI);
        bobPhase+=dt*speed*2*Math.PI/strideLength;
        if(Math.floor(bobPhase/Math.PI)!==lastStep)sound?.footstep('tile',.72);
      }
      if(time===duration||time===end){
        if(!reducedMotion.matches&&time===duration)observerView=true;
        camTween=null;
        if(time===end){
          easeView(.52);
          walkPosition.copy(mark);walkPosition.y=eyeHeight;
          insideYaw=chairPose?2.12:state.yaw;insidePitch=chairPose?-.42:-.18;
          observerView=pose.originalObserver;pose=null;selectedView=null;
        }
        updateViewTools();
      }
      return true;
    }
    let followYaw=0;
    function freeCameraDistance(origin,heading){
      const dx=-Math.sin(heading),dz=-Math.cos(heading);
      for(let r=.26;r<6.65;r+=.26){
        const x=origin.x+r*dx,z=origin.z+r*dz;
        if(barriers.some(b=>b.active!==false&&Math.abs(x-b.x)<b.w/2+.21&&Math.abs(z-b.z)<b.d/2+.21)
          ||(x> -2.96&&x<.39&&z>3.85&&z<6.1))return Math.max(.32,r-.26);
      }
      return 6.65;
    }
    function frameResident(dt){
      const state=residentState;
      if(!pose){
        const floor=walkPosition.z>6.25&&walkPosition.z<14.1?walkPosition.y-eyeHeight:0;
        state.pelvis.set(walkPosition.x-.27*Math.sin(insideYaw),floor+hipHeight,walkPosition.z-.27*Math.cos(insideYaw));
        state.floor=floor;state.walk=Math.min(1,walkVelocity.length()/4.5);
        state.stride=(walkVelocity.x*Math.sin(insideYaw)+walkVelocity.y*Math.cos(insideYaw))/strideLength;
        const turning=Math.min(1,Math.abs(turnVelocity)/1.9);
        if(turning>0&&state.walk<.21){state.stride=.58*turning;state.walk=.24*turning;}
        state.gaze=-turnVelocity*.132;
        state.yaw=insideYaw;state.grip=state.legLift=state.sit=state.recline=state.lean=state.chair=0;
      }
      const watch=observerView||!!camTween;
      state.pitch=insidePitch;state.still=reducedMotion.matches;state.firstPerson=(!watch&&!blendCamera)&&view==='inside';
      const bedTime=pose?.key==='bed'?pose.progress-pose.approach:-1;
      const cover=phase(bedTime,2.13,3.23);
      settleDuvet(cover,phase(bedTime,.01,.96)*(1-cover));
      resident.update(dt,state);
      if(!watch||view!=='inside')return;
      let wide=0;
      if(pose){
        focus.set(...pose.spot.focus);
        shot.set(...pose.spot.shot);
        if(camera.aspect<.78&&pose.key==='bed'){
          // Frame the entire length of the mattress on portrait screens.
          shot.set(-4.92,5.43,.26);
          focus.set(4.36,1.98,2.69);
        }
        if(camTween){
          // The wide camera stays on one side of the approach path. Move
          // to the closer seated composition as the knees bend.
          const t=pose.progress-pose.approach-(pose.key==='chair' ? .65 : 0);
          wide=1-phase(t,.12,1.4);
          focus.lerp(state.pelvis,.86*wide);
          if(pose.spot.approachShot)shot.lerp(eye.set(...pose.spot.approachShot),wide);
        }
        shot.sub(focus).applyAxisAngle(camera.up,observerAngle).add(focus);
        if(observerAngle){
          const direction=Math.atan2(focus.x-shot.x,focus.z-shot.z);
          const distance=Math.hypot(shot.x-focus.x,shot.z-focus.z);
          const clearance=freeCameraDistance(focus,direction);
          if(clearance<distance){
            shot.x=focus.x-clearance*Math.sin(direction);
            shot.z=focus.z-clearance*Math.cos(direction);
            // Lift the camera if the orbit runs into the wall behind a seat.
            shot.y=Math.max(shot.y,focus.y+Math.min(4.35,distance-clearance));
          }
        }
      }else{
        focus.copy(state.pelvis);focus.y+=.22;
        // Find a shoulder angle with room for the camera before approaching
        // the wall. Keep the previous side if both are equally good.
        let best=-Infinity,heading=insideYaw;
        for(const a of [0,.55,-.55,1.16,-1.16,1.78,-1.78,2.3,-2.3,Math.PI]){
          const h=insideYaw+a;
          const room=freeCameraDistance(focus,h);
          const score=room-Math.abs(a)*.86-Math.abs(angleMix(h,followYaw,1)-h)*.34;
          if(score>best){best=score;heading=h;}
        }
        followYaw=blendCamera||reducedMotion.matches?heading:angleMix(followYaw,heading,1-Math.exp(-dt*8));
        const radius=freeCameraDistance(focus,followYaw);
        shot.set(focus.x-Math.sin(followYaw)*radius,focus.y+1.38,focus.z-Math.cos(followYaw)*radius);
        wide=.55;
      }
      camera.position.copy(shot);camera.lookAt(focus);
      camera.fov=Math.min(92,(camera.aspect<.85?76:61)+(distance-27)*1.2+wide*15);
      camera.updateProjectionMatrix();
    }
    const poseAction=key=>{
      const bed=key==='bed',seated=pose?.key===key;
      return {icon:bed?'bed':'seat',intent:seated?'off':'on',
        label:seated?(bed?'Get up':'Stand up'):(bed?'Lie down':'Sit down'),run:()=>seated?exitPose():enterPose(key)};
    };
    const onOff=(on,label='')=>on?`Turn ${label}Off`.replace('  ',' '):`Turn ${label}On`.replace('  ',' ');
    const lampParts=[];byName('window-bedside-drawer-lamp-charging')?.traverse(o=>{if(o.isMesh&&o.getWorldPosition(new T.Vector3()).distanceTo(bedsideLight.position)<.75)lampParts.push(o);});
    const interactables=[
      ...doors.map(d=>({id:'door-'+d.id,title:d.title,targets:[d.group],actions:()=>[
        {icon:'door',intent:d.open?'off':'on',label:d.open?'Close':'Open',run:()=>toggleDoor(d)}]})),
      {id:'wardrobe',title:'Wardrobe',targets:[wardrobe],actions:()=>[
        {icon:'door',intent:isOn('wardrobe')?'off':'on',label:isOn('wardrobe')?'Close':'Open',run:()=>{setMover('wardrobe',!isOn('wardrobe'));sound?.door(isOn('wardrobe'));}}]},
      {id:'curtains',title:'Curtains',targets:[curtains],actions:()=>[
        {icon:'curtain',intent:isOn('curtains')?'off':'on',label:isOn('curtains')?'Open Curtains':'Close Curtains',run:()=>{setMover('curtains',!isOn('curtains'));sound?.rustle();}}]},
      {id:'bed',reach:11,title:'Bed',targets:[byName('simple-neutral-linen-bed')],actions:()=>[poseAction('bed')]},
      {id:'sofa',reach:11,title:'Sofa',targets:[byName('connected-l-sofa-three-plus-one'),byName('integrated-one-seat-return-under-ac')],actions:()=>[poseAction('sofa')]},
      {id:'chair',reach:11,title:'Gaming chair',targets:[byName('high-back-black-red-gaming-chair')],actions:()=>[poseAction('chair')]},
      {id:'front-sofa',reach:11,title:'Sofa',targets:floorExtension.frontSofaParts,actions:()=>[poseAction('frontSofa')]},
      {id:'lamp',title:'Bedside lamp',targets:lampParts,actions:()=>[
        {icon:'bulb',sfx:'click',intent:lampOn?'off':'on',label:onOff(lampOn),run:()=>{lampOn=!lampOn;}}]},
      {id:'monitor',title:'Desktop monitor',targets:[monitorPivot],actions:()=>[
        {icon:'power',sfx:'click',intent:circuits.desk?'off':'on',label:onOff(circuits.desk,'Desk Power '),run:()=>{circuits.desk=!circuits.desk;}}]},
      {id:'back-tv',title:'TV',targets:[byName('large-tilting-tv-wall-mount')],actions:()=>{const on=circuits.desk&&backTvOn;return[
        {icon:'power',sfx:'tv',intent:on?'off':'on',label:onOff(on),run:()=>{if(on)backTvOn=false;else{backTvOn=true;circuits.desk=true;}}}];}},
      {id:'front-tv',title:'TV',targets:[floorExtension.tvSurface],actions:()=>{const on=floorExtension.tvRequested();return[
        {icon:'power',sfx:'tv',intent:on?'off':'on',label:onOff(on),run:()=>floorExtension.setTv(!on)}];}},
      {id:'switchboard',title:'Switchboard',targets:[byName('interactive-desk-switchboard')],actions:()=>[
        {icon:'bulb',sfx:'click',intent:circuits.cove?'off':'on',label:onOff(circuits.cove,'Light '),run:()=>{circuits.cove=!circuits.cove;}},
        {icon:'fan',sfx:'click',intent:fanRunning?'off':'on',label:onOff(fanRunning,'Fan '),run:()=>{fanRunning=!fanRunning;}},
        {icon:'power',sfx:'click',intent:circuits.desk?'off':'on',label:onOff(circuits.desk,'Desk Power '),run:()=>{circuits.desk=!circuits.desk;}}]},
      {id:'wall-fan',title:'Wall fan',targets:[byName('wall-fan-mount'),byName('wall-fan-oscillation')],actions:()=>[
        {icon:'fan',sfx:'click',intent:fanRunning?'off':'on',label:onOff(fanRunning),run:()=>{fanRunning=!fanRunning;}}]},
      {id:'ceiling-fan',title:'Ceiling fan',targets:[floorExtension.frontFan],reach:9.5,actions:()=>[
        {icon:'fan',sfx:'click',intent:frontFanRunning?'off':'on',label:onOff(frontFanRunning),run:()=>{frontFanRunning=!frontFanRunning;}}]},
      ...floorExtension.plateMeshes.map((plate,i)=>({id:'front-switch-'+i,title:'Switches',targets:[plate],actions:()=>{const lit=floorExtension.frontLightsOn();return[
        {icon:'bulb',sfx:'click',intent:lit?'off':'on',label:onOff(lit,'Light '),run:()=>floorExtension.setFrontLights(!lit)},
        {icon:'fan',sfx:'click',intent:frontFanRunning?'off':'on',label:onOff(frontFanRunning,'Fan '),run:()=>{frontFanRunning=!frontFanRunning;}}];}})),
      {id:'ac',title:'Air conditioner',targets:[acBody,acVane],reach:10,actions:()=>[
        {icon:'ac',intent:acOn?'off':'on',label:onOff(acOn),run:()=>{acOn=!acOn;setMover('acVane',acOn);sound?.beep();}}]},
      {id:'wc',title:'Toilet',targets:[...floorExtension.wcParts,floorExtension.lidPivot,floorExtension.seatPivot],actions:()=>{
        const list=[poseAction('wc'),
          {icon:'lid',intent:isOn('lid')?'off':'on',label:isOn('lid')?'Close Lid':'Open Lid',run:()=>{const open=!isOn('lid');setMover('lid',open);if(!open)setMover('seat',false);sound?.click(open);}}];
        if(isOn('lid'))list.push({icon:'lid',intent:isOn('seat')?'off':'on',label:isOn('seat')?'Lower Seat':'Lift Seat',run:()=>{setMover('seat',!isOn('seat'));sound?.click(isOn('seat'));}});
        list.push({icon:'water',intent:'on',label:'Flush',run:()=>{if(!floorExtension.flush()){showToast('Cistern is refilling…');return false;}sound?.flush();}});
        return list;}},
      {id:'shower',title:'Shower',targets:floorExtension.showerParts,actions:()=>{const on=floorExtension.showerOn();return[
        {icon:'water',sfx:'click',intent:on?'off':'on',label:onOff(on),run:()=>floorExtension.setShower(!on)}];}},
      {id:'basin',title:'Wash basin tap',targets:floorExtension.basinParts,actions:()=>{const on=floorExtension.tapOn();return[
        {icon:'water',sfx:'click',intent:on?'off':'on',label:onOff(on),run:()=>floorExtension.setTap(!on)}];}}
    ];
    const itemsById=new Map(interactables.map(item=>[item.id,item]));
    for(const item of interactables)for(const target of item.targets)target?.traverse(o=>{if(!o.userData.interactId)o.userData.interactId=item.id;});
    await loader.step(73,'Calculating soft shadows');
    lighting=window.createRoomLighting(T,model,renderer,mobileRendering,
      new Set([door,curtains,chair,...wardrobeDoors,fanYaw,floorExtension.wcDoor,floorExtension.balconyDoor]));
    lighting.apply(switchedOffScreen);
    for(const o of [curvedScreen,tvScreen,...boardSwitches,...curtainDrapes,...animeReverseFaces,...bedArtReverse])dynamic.add(o);
    rendering.batch(model,dynamic);
    const prompt=root.querySelector('[data-interact-prompt]'),promptCard=prompt.querySelector('.interact-card');
    const promptTitle=prompt.querySelector('[data-interact-title]'),promptList=prompt.querySelector('[data-interact-actions]');
    const toast=root.querySelector('[data-interact-toast]');
    const projected=new T.Vector3();let promptSignature='',promptTargetId='',promptActions=[],toastTimer,activeItem=null;const activeAnchor=new T.Vector3();
    function showToast(message){
      toast.textContent=message;toast.hidden=false;toast.classList.remove('is-visible');void toast.offsetWidth;toast.classList.add('is-visible');
      clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toast.classList.remove('is-visible');toast.hidden=true;},2400);
    }
    const pickRay=new T.Raycaster();pickRay.params.Line.threshold=.01;pickRay.params.Points.threshold=.01;
    const visibleChain=o=>{for(let p=o;p;p=p.parent)if(!p.visible)return false;return true;};
    function pickAt(ndcX,ndcY){
      pickRay.setFromCamera(new T.Vector2(ndcX,ndcY),camera);
      for(const hit of pickRay.intersectObject(model,true)){
        if(hit.object.userData.noPick||!hit.object.isMesh||!visibleChain(hit.object))continue;
        return hit;
      }
      return null;
    }
    function openCardFor(hit,quiet){
      if(camTween||gesture)return false;
      const id=hit?.object.userData.interactId,item=id&&itemsById.get(id);
      if(!item){closeCard();return false;}
      if(hit.distance>(item.reach||7.5)){if(!quiet)showToast(`Move closer to the ${item.title.toLowerCase()}`);closeCard();return false;}
      activeItem=item;activeAnchor.copy(hit.point);promptSignature='';draw();return true;
    }
    function closeCard(){if(!activeItem&&prompt.hidden)return;activeItem=null;prompt.hidden=true;promptSignature=promptTargetId='';promptActions=[];}
    const iconFor={door:'#icon-door',power:'#icon-power',bulb:'#icon-bulb',fan:'#icon-fan',seat:'#icon-seat',bed:'#icon-bed',water:'#icon-water',ac:'#icon-ac',lid:'#icon-lid',curtain:'#icon-curtain'};
    function updatePrompt(){
      if(activeItem&&(view!=='inside'||(!pose&&!camTween&&walkPosition.distanceTo(activeAnchor)>(activeItem.reach||7.5)+3)))closeCard();
      const target=activeItem;
      if(!target){if(!prompt.hidden)closeCard();return;}
      promptActions=target.actions();
      const signature=target.id+'|'+promptActions.map(a=>a.label).join('|');
      if(signature!==promptSignature){
        const focusedIndex=promptList.contains(document.activeElement)?Number(document.activeElement.dataset.index):-1;
        promptTitle.textContent=target.title;
        promptList.replaceChildren(...promptActions.map((action,i)=>{
          const button=document.createElement('button');button.type='button';button.className='interact-action';button.dataset.index=i;button.dataset.intent=action.intent;
          button.setAttribute('aria-label',`${target.title}: ${action.label}`);
          button.innerHTML=`<svg class="icon" aria-hidden="true"><use href="${iconFor[action.icon]||'#icon-power'}"/></svg><span></span><kbd aria-hidden="true">${promptActions.length>1?i+1:'E'}</kbd>`;
          button.querySelector('span').textContent=action.label;return button;
        }));
        if(focusedIndex>=0)promptList.children[Math.min(focusedIndex,promptActions.length-1)]?.focus({preventScroll:true});
        if(target.id!==promptTargetId){prompt.classList.remove('is-entering');void prompt.offsetWidth;prompt.classList.add('is-entering');}
        promptSignature=signature;promptTargetId=target.id;prompt.hidden=false;
      }
      projected.copy(activeAnchor).project(camera);
      const w=stage.clientWidth,h=stage.clientHeight;
      if(projected.z<1&&Math.abs(projected.x)<.95&&Math.abs(projected.y)<.95){
        const cw=promptCard.offsetWidth||180,ch=promptCard.offsetHeight||60;
        const x=T.MathUtils.clamp((projected.x+1)/2*w,cw/2+12,w-cw/2-12),y=T.MathUtils.clamp((1-projected.y)/2*h,ch+32,h-120);
        prompt.classList.remove('is-docked');prompt.style.transform=`translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      }else{prompt.classList.add('is-docked');prompt.style.transform='';}
    }
    function runPromptAction(index){
      const action=promptActions[index];if(!action)return;
      if(['monitor','back-tv','front-tv','lamp','switchboard'].includes(activeItem?.id)||activeItem?.id.startsWith('front-switch-')){
        triggerGesture(activeItem.id,action);return;
      }
      try{if(action.run()===false)return;}catch(error){console.error(error);showToast('That control is unavailable right now');return;}
      if(action.sfx==='tv')sound?.tv(action.intent==='on');else if(action.sfx==='click')sound?.click(action.intent==='on');
      draw();save();
    }
    promptList.addEventListener('click',e=>{const button=e.target.closest('.interact-action');if(button)runPromptAction(Number(button.dataset.index));});
    window.addEventListener('keydown',e=>{
      if(!ready||e.repeat||/INPUT|SELECT|TEXTAREA|SUMMARY/.test(e.target.tagName))return;
      if(e.code==='KeyV'&&view==='inside'){changePerspective();return;}
      if(e.code==='Escape'&&!activeItem&&pose){exitPose();return;}
      if(e.code==='Escape'&&activeItem){closeCard();return;}
      if(e.code==='KeyE'){
        if(view!=='inside')return;e.preventDefault();
        if(activeItem)runPromptAction(0);else if(!openCardFor(pickAt(0,0)))showToast('Look at something nearby and press E');
      }
      else if(/^Digit[1-9]$/.test(e.code)&&activeItem&&promptActions.length>1){e.preventDefault();runPromptAction(Number(e.code.slice(5))-1);}
    });
    const presets={
      inside:[-2.02,eyeHeight,3.14,2.37,-.25,29],
      mirror:[-1.99,eyeHeight,1.65,0,-.16,18],
      desk:[-.45,eyeHeight,-.68,2.035,-.286,26],
      storage:[.15,eyeHeight,-2.85,.19,-.265,28],
      gallery:[2.2,eyeHeight,1.65,-2.04,-.27,30],
      ceiling:[0,eyeHeight,0,2.35,.96,32],
      passage:[3.95,eyeHeight,7.3,0,-.14,26],
      front:[1.5,eyeHeight,21.75,-.22,-.13,29],
      stairs:[-1.05,eyeHeight,7.08,-.28,-.33,30],
      wash:[-.2,eyeHeight,15.7,-.76,-.3,32],
      balcony:[0,eyeHeight,33.5,.2,-.25,27]
    };
    const selector=root.querySelector('[data-view-select]');
    const hint=root.querySelector('.walk-hint');
    function chooseView(key){
      resetPose();
      observerView=false;updateViewTools();
      if(key==='mirror')setMover('wardrobe',false);
      selectedView=key;
      if(presets[key]){
        view='inside';
        const [x,y,z,yaw,pitch,zoom]=presets[key];
        walkPosition.set(x,y,z);insideYaw=yaw;insidePitch=pitch;distance=zoom;
        if(camera.aspect<.8){
          if(key==='storage'){insideYaw=.44;insidePitch=-.395;}
          if(key==='gallery')insideYaw=-2.16;
          if(key==='desk')insideYaw=2.13;
        }
      }else{
        view=key;theta=key==='top'?0:-.56;phi=key==='top'?.0001:.76;distance=26;
      }
    }
    chooseView('inside');
    let uiState='';
    function draw(){dirty=true;}
    function render(){
      dirty=false;
      const inside=view==='inside',interior=inside;
      tvPivot.rotation.x=T.MathUtils.degToRad(tvTilt);
      const vertical=43+(distance-15)*1.44;
      const portrait=Math.max(0,1.32-camera.aspect);
      camera.fov=interior?Math.min(92,vertical+portrait*24):39;
      camera.updateProjectionMatrix();
      camera.up.set(0,view==='top'?0:1,view==='top'?1:0);
      if(interior){camera.position.copy(inside?walkPosition:new T.Vector3(0,5.25,0));if(inside&&bobAmount>0&&!reducedMotion.matches){const sway=Math.cos(bobPhase)*.03*bobAmount;camera.position.y+=Math.abs(Math.sin(bobPhase))*.07*bobAmount-.035*bobAmount;camera.position.x-=Math.cos(insideYaw)*sway;camera.position.z+=Math.sin(insideYaw)*sway;}camera.lookAt(camera.position.x+Math.sin(insideYaw)*Math.cos(insidePitch),camera.position.y+Math.sin(insidePitch),camera.position.z+Math.cos(insideYaw)*Math.cos(insidePitch));}
      else{const fit=Math.max(1,.52/camera.aspect),radius=distance*2.62;camera.position.set(radius*fit*Math.sin(phi)*Math.sin(theta),2.4+radius*fit*Math.cos(phi),15+radius*fit*Math.sin(phi)*Math.cos(theta));camera.lookAt(0,2.4,15);}
      frameResident(frameDelta);interpolateView(frameDelta);
      walls.left.visible=interior||camera.position.x>.8;walls.right.visible=interior||camera.position.x<-.8;walls.back.visible=interior||camera.position.z>.8;
      animeReverseFaces.forEach(art=>art.visible=!walls.left.visible);
      bedArtReverse.forEach(art=>art.visible=!walls.back.visible);
      front.visible=interior||camera.position.z<-.8;frontLow.visible=!front.visible;curtains.visible=front.visible;ceiling.visible=interior;
      windowAssembly.visible=true;floorExtension.update(interior,nightMix,walkPosition.z);

      const zone=(Math.abs(walkPosition.x)>6.3||walkPosition.z>36.3||walkPosition.z< -6.3)?'Outside':walkPosition.z<6.2?'Back room':walkPosition.z<20.2?(walkPosition.x>1.5||walkPosition.z<8.4?'Passage':walkPosition.z<14.2?'Stairs':walkPosition.x> -1.4?'Toilet':'Wash & shower'):walkPosition.z<32.2?'Front room':walkPosition.z<36.3?'Balcony':'Outside';
      const dusk=Math.sin(nightMix*Math.PI);sun.intensity=interior?(usePostProcessing?mix(5.2,.16)+dusk*.65:mix(1.04,.07)):mix(2.2,.7);
      ambient.intensity=interior?mix(1.05,.32):1.6;sun.color.copy(sunDay).lerp(sunNight,nightMix).lerp(sunDusk,dusk*.85);ambient.color.copy(skyDay).lerp(skyNight,nightMix).lerp(skyDusk,dusk*.5);
      lighting.update(1-nightMix,1-.8*movers.curtains.value,levels.cove*mix(.66,1.2),levels.front);
      ceilingGlow.emissiveIntensity=levels.cove*mix(.8,1.4);
      curvedScreen.material=levels.desk>.01?pcScreen:switchedOffScreen;
      pcScreen.color.setScalar(.14*levels.desk);pcScreen.emissiveIntensity=.86*levels.desk;
      pcLight.intensity=levels.desk*2.4;pcGlow.emissiveIntensity=levels.desk*1.5;lightBarGlow.emissiveIntensity=levels.desk*2.2;deskLight.intensity=levels.desk*mix(2.5,6);tvScreen.material=levels.backTv>.01?tvOnMaterial:switchedOffScreen;tvOnMaterial.color.setScalar(.18*levels.backTv);tvOnMaterial.emissiveIntensity=.7*levels.backTv;floorExtension.setTvLevel(levels.frontTv);floorExtension.setFrontLevel(levels.front);
      for(const rocker of boardSwitches){const on=rocker.userData.circuit==='fan'?fanRunning:circuits[rocker.userData.circuit];rocker.userData.targetX=on?-.1:.1;if(reducedMotion.matches)rocker.rotation.x=rocker.userData.targetX;rocker.userData.indicator.visible=on;}
      bedsideLight.intensity=levels.lamp*mix(1.65,3.4);shadeMat.emissiveIntensity=levels.lamp*mix(.58,1.1);
      renderer.toneMappingExposure=mix(1.06,1.18);
      const viewKey=!inside?view:selectedView||({'Front room':'front',Stairs:'stairs',Toilet:'wash','Wash & shower':'wash',Balcony:'balcony',Passage:'passage'}[zone]||'inside');
      const currentUI=[viewKey,lightMode,evening,fanRunning,frontFanRunning,circuits.cove,circuits.desk,sofaColor,tvTilt,floorExtension.tvRequested(),sound?.isMuted(),distance].join();
      if(uiState!==currentUI){
        uiState=currentUI;
        sofaFabric.color.set(sofaPalettes[sofaColor].color);
        sofaPiping.color.copy(sofaFabric.color).multiplyScalar(.8);
        duvetMat.color.copy(sofaFabric.color);
        pillowFabric.color.copy(sofaFabric.color).lerp(new T.Color('#eee8dc'),.76);
        root.querySelector('[data-sofa-color]').value=sofaColor;
        root.querySelector('[data-tv-angle]').textContent=tvTilt+'°';
        root.querySelector('[data-tv-tilt]').value=tvTilt;
        root.querySelector('.walk-controls').hidden=!inside;hint.hidden=!inside;viewPerson.hidden=!inside;
        root.querySelector('[data-auto]').checked=lightMode==='auto';
        root.querySelectorAll('[data-light]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.light===(evening?'night':'day'))));
        const frontTvButton=root.querySelector('[data-front-tv]');
        frontTvButton.textContent=floorExtension.tvRequested()?'Turn front TV off':'Turn front TV on';
        frontTvButton.setAttribute('aria-pressed',String(floorExtension.tvRequested()));
        root.querySelectorAll('[data-circuit]').forEach(input=>input.checked=circuits[input.dataset.circuit]);
      const soundToggle=root.querySelector('[data-sound]'),soundOff=!sound||sound.isMuted();soundToggle.setAttribute('aria-pressed',String(!soundOff));soundToggle.setAttribute('aria-label',soundOff?'Turn sound on':'Turn sound off');soundToggle.title=soundOff?'Sound off':'Sound on';soundToggle.querySelector('use').setAttribute('href',soundOff?'#icon-mute':'#icon-sound');
      const anyFan=fanRunning||frontFanRunning,fanButton=root.querySelector('[data-fan]');fanButton.setAttribute('aria-pressed',String(anyFan));fanButton.setAttribute('aria-label',anyFan?'Turn fans off':'Turn fans on');fanButton.title=anyFan?'Fans on':'Fans off';
      root.querySelector('[data-zoom]').value=Math.round((34-distance)/19*100);
      selector.value=viewKey;
      selector.style.setProperty('--select-width',Math.max(122,selector.selectedOptions[0].text.length*7.8+62)+'px');
      root.querySelector('[data-zoom-step="1"]').disabled=distance<=15;
      root.querySelector('[data-zoom-step="-1"]').disabled=distance>=34;
      }
      const nextShadowState=[view,...doors.map(d=>d.open&&!d.swing),movers.curtains.value===1,movers.wardrobe.value===1,walls.left.visible,walls.right.visible,walls.back.visible,front.visible].join();
      if(nextShadowState!==shadowState){renderer.shadowMap.needsUpdate=true;shadowState=nextShadowState;}
      if(usePostProcessing){
        renderer.setRenderTarget(renderTarget);renderer.render(scene,camera);renderer.setRenderTarget(null);renderer.render(postScene,postCamera);
      }else renderer.render(scene,camera);
      updatePrompt();
    }
    function save(){roomState?.setWidgetState({modelContent:{roomSize:'12 × 12 ft back room; approximate full-floor extension',view,camera:interiorView()?'walkthrough, eye level':'whole-floor overview',ceiling:'back room only: simple warm off-white PVC panels concealing gatar-patiya, slim perimeter tray with warm cove lighting only',lighting:evening?'warm perimeter cove lighting and bedside lamp':'daylight with soft cove lighting and bedside lamp',wallColors:{animeSideWall:'full wall warm peach-beige matching reference',otherWalls:'warm off-white'},sofaColor:sofaPalettes[sofaColor].label,sofa:'One connected L-shaped fabric sectional: three seats along anime wall plus one integrated seat returning along AC wall; no arm between sections; clear of door swing',workstation:{chair:'black and muted red racing-style gaming chair, high back, headrest and lumbar cushions, side bolsters, adjustable arms and five twin casters',pc:'desktop tower below the desk on a low riser at the far end, mesh intake fans, side window, motherboard and GPU; no RGB',laptop:'silver MacBook Air M2, black keyboard, large trackpad, notched display, MagSafe and two USB-C ports, open on raised aluminum holder',displays:'reference-style curved black monitor with slim bezels and round base, rotated sideways 15 degrees and tilted backward 10 degrees, independent Windows-style PC desktop with blue silk wallpaper and dark code editor; MacBook retains its macOS-style landscape wallpaper; 43-inch TV-style screen on tilting wall mount',tvTiltDegrees:tvTilt,details:'staggered 75-percent keyboard with shaped keycaps and legends, sculpted wireless mouse with split buttons and wheel, soundbar, remote, USB ports and cable tray; clear desk without lamp or wall accessories organizer'},bed:'simple bed with warm off-white fitted sheet, duvet linked to the selected sofa theme, matching pale pillow, gentle folds and short side drape',storage:{wardrobe:'between door and window, 2.8 ft wide × 1.8 ft deep, full-length live reflective mirror on left door',bedside:'two drawers beneath window beside bed, lamp, charging socket and USB ports'},wallDecor:'Individual anime reference decor cutouts over continuous peach plaster, raised above sofa; three slim black-framed neutral prints below AC on back wall; natural wood slats; no RGB',fan:{type:'wall-mounted oscillating',position:'on right wall between bed and desk',running:fanRunning}},privateContent:{lightMode,circuits:{...circuits},version:2,decorVersion:1,roomStyleVersion:2,furnitureVersion:1,paletteVersion:1,bedArtVersion:1,workstationVersion:1,sofaVersion:2,sofaFinishVersion:2,sofaColor,tvTilt,theta,phi,distance,view,evening,insideYaw,insidePitch,fanRunning,interactions:{doors:Object.fromEntries(doors.map(d=>[d.id,d.open])),backTv:backTvOn,lamp:lampOn,frontLights:floorExtension.frontLightsOn(),frontFan:frontFanRunning,frontTv:floorExtension.tvRequested(),ac:acOn,wardrobe:isOn('wardrobe'),curtains:isOn('curtains'),lid:isOn('lid'),seat:isOn('seat')},soundMuted:!!sound?.isMuted()}})?.catch(()=>{});}
    function interiorView(){return view==='inside';}
    function resizeScene(){
      const w=Math.max(stage.clientWidth,1),h=Math.max(stage.clientHeight,1);
      const pixelBudget=mobileRendering?1400000:2550000;
      renderer.setPixelRatio(Math.min(devicePixelRatio,mobileRendering?1.65:2,Math.sqrt(pixelBudget/(w*h))));
      renderer.setSize(w,h,false);
      const size=renderer.getDrawingBufferSize(new T.Vector2());
      if(usePostProcessing){renderTarget.setSize(size.x,size.y);postMat.uniforms.resolution.value.copy(size);}
      camera.aspect=w/h;camera.updateProjectionMatrix();draw();
    }
    const resize=new ResizeObserver(resizeScene);
    selector.addEventListener('change',e=>{chooseView(e.target.value);selector.blur();draw();save();});
    root.querySelectorAll('[data-light]').forEach(b=>b.addEventListener('click',()=>{
      lightMode=b.dataset.light;evening=isEvening();draw();save();b.blur();
    }));
    root.querySelector('[data-auto]').addEventListener('change',e=>{
      lightMode=e.target.checked?'auto':(evening?'night':'day');evening=isEvening();draw();save();
    });
    const fullscreen=root.querySelector('[data-fullscreen]');
    fullscreen.hidden=!document.fullscreenEnabled;
    fullscreen.addEventListener('click',async()=>{
      try{if(document.fullscreenElement)await document.exitFullscreen();else await root.requestFullscreen();}
      catch{showToast('Fullscreen is unavailable in this browser');}
    });
    document.addEventListener('fullscreenchange',()=>{
      const full=!!document.fullscreenElement;
      fullscreen.title=full?'Exit fullscreen':'Enter fullscreen';fullscreen.setAttribute('aria-label',fullscreen.title);
      fullscreen.querySelector('use').setAttribute('href',full?'#icon-shrink':'#icon-expand');
    });
    root.querySelectorAll('[data-turn]').forEach(b=>b.addEventListener('click',()=>{if(interiorView()){insideYaw-=Number(b.dataset.turn)*.3;view='inside';}else{theta+=Number(b.dataset.turn)*.3;}draw();save();}));
    root.querySelectorAll('[data-circuit]').forEach(input=>input.addEventListener('change',()=>{circuits[input.dataset.circuit]=input.checked;draw();save();}));
    root.querySelector('[data-front-tv]').addEventListener('click',()=>{floorExtension.toggleTv();draw();save();});
    root.querySelector('[data-fan]').addEventListener('click',()=>{setAllFans(!(fanRunning||frontFanRunning));sound?.click(fanRunning);draw();save();});
    const soundButton=root.querySelector('[data-sound]');
    soundButton.addEventListener('click',()=>{if(!sound){showToast('Sound is not supported in this browser');return;}sound.unlock();sound.setMuted(!sound.isMuted());if(!sound.isMuted())sound.click(true);draw();save();});
    root.querySelector('[data-zoom]').addEventListener('input',e=>{distance=34-Number(e.target.value)/100*19;draw();});root.querySelector('[data-zoom]').addEventListener('change',save);
    root.querySelectorAll('[data-zoom-step]').forEach(button=>button.addEventListener('click',()=>{distance=Math.max(15,Math.min(34,distance-Number(button.dataset.zoomStep)*1.5));draw();save();}));
    root.querySelector('[data-tv-tilt]').addEventListener('input',e=>{tvTilt=Number(e.target.value);draw();});root.querySelector('[data-tv-tilt]').addEventListener('change',save);
    root.querySelector('[data-sofa-color]').addEventListener('change',e=>{sofaColor=e.target.value;draw();save();});
    const options=root.querySelector('.room-options');
    document.addEventListener('pointerdown',e=>{if(options.open&&!options.contains(e.target))options.open=false;});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&options.open){options.open=false;options.querySelector('summary').focus();}});
    // Fixed buttons support both a short step and continuous press-and-hold.
    const movement={x:0,y:0},keys=new Set(),moveButtons=[...root.querySelectorAll('[data-move]')];
    const directions={forward:[0,1],back:[0,-1],left:[-1,0],right:[1,0]};
    let movePointer=null;
    function stopMovement(){
      movement.x=movement.y=0;keys.clear();movePointer=null;
      moveButtons.forEach(button=>button.removeAttribute('data-held'));
    }
    function stepDirection(button,dt){
      [movement.x,movement.y]=directions[button.dataset.move];walk(dt);draw();
    }
    for(const button of moveButtons){
      button.addEventListener('pointerdown',e=>{
        if(view!=='inside'||movePointer!==null||e.button!==0)return;
        e.preventDefault();button.focus({preventScroll:true});movePointer=e.pointerId;
        button.setPointerCapture(e.pointerId);button.setAttribute('data-held','');
        stepDirection(button,.06);
      });
      for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,e=>{
        if(e.pointerId===movePointer){stopMovement();save();}
      });
      button.addEventListener('click',e=>{
        if(e.detail===0&&view==='inside'){stepDirection(button,.12);stopMovement();save();}
      });
      button.addEventListener('contextmenu',e=>e.preventDefault());
    }
    root.querySelector('[data-view-select]').addEventListener('change',()=>{stopMovement();walkVelocity.set(0,0);turnVelocity=0;bobAmount=0;pose=null;camTween=null;closeCard();});
    const movementKeys=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight'];
    window.addEventListener('keydown',e=>{if(!ready||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;if(movementKeys.includes(e.code)&&view==='inside'){e.preventDefault();keys.add(e.code);}});
    window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',stopMovement);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stopMovement();});
    // Wall collision includes clear doorways. Outside remains explorable at floor level.
    const bedroomBarriers=[{x:-6.1,z:0,w:.18,d:12},{x:6.1,z:0,w:.18,d:12},{x:0,z:-6.1,w:12.4,d:.18},
      {x:-6,z:6.1,w:.25,d:.18},{x:-1.3,z:6.1,w:3.15,d:.18},{x:3.15,z:6.1,w:5.7,d:.18}];
    const barriers=[...bedroomBarriers,...floorExtension.barriers,...doors.map(d=>d.barrier)];
    // Furniture clearance leaves a walkable aisle between the end of the
    // sectional and the workstation, as well as space beside the bed.
    const furniture=[
      [-5.98,-3.38,-5.97,.59],[-3.38,-1.27,-5.96,-3.36],
      [-2.72,.12,4.05,6],[2.96,5.96,-.53,5.98],[1.21,2.91,4.53,5.96],
      [3.45,5.96,-5.95,-.95],[1.25,3.25,-4.59,-2.59],[2.92,5.65,22.69,29.92],
      [-4.53,-1.1,20.96,23.35],[-4.62,-3.38,23.35,24.75],
      [-2.2,-1,23.35,24.75],[-5.9,-4.8,23.85,29.35]
    ];
    function blocked(x,z){
      return barriers.some(b=>b.active!==false&&Math.abs(x-b.x)<b.w/2+.29&&Math.abs(z-b.z)<b.d/2+.29)
        ||furniture.some(b=>x>b[0]-.32&&x<b[1]+.32&&z>b[2]-.32&&z<b[3]+.32)
        ||(x-.8)**2+(z-26.8)**2<1.58**2;
    }
    let turnVelocity=0;const WALK_SPEED=4.5,TURN_SPEED=1.9,walkVelocity=new T.Vector2(),desiredVelocity=new T.Vector2();
    function walk(dt){
      if(view!=='inside'){walkVelocity.set(0,0);bobAmount=0;turnVelocity=0;return false;}
      let side=movement.x+(keys.has('KeyD')||keys.has('ArrowRight')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')?1:0);
      let forward=movement.y+(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0);
      const magnitude=Math.hypot(side,forward),hasInput=magnitude>=.08;
      if(camTween)return false;
      if(pose){if(hasInput){exitPose();closeCard();}return false;}
      if(hasInput){selectedView=null;root.classList.add('exploring');}
      // Left/right turn the view like walking in a real room; forward/back walk where you face.
      turnVelocity+=(side*TURN_SPEED-turnVelocity)*Math.min(1,dt*10);
      if(Math.abs(turnVelocity)<.01&&!side)turnVelocity=0;else insideYaw-=turnVelocity*dt;
      if(forward&&Math.abs(insidePitch)>.01)insidePitch+=(0-insidePitch)*Math.min(1,dt*1.6);
      if(forward){const k=(forward<0 ? .68 : 1)*WALK_SPEED/Math.max(1,Math.abs(forward));desiredVelocity.set(Math.sin(insideYaw)*forward*k,Math.cos(insideYaw)*forward*k);}
      else desiredVelocity.set(0,0);
      walkVelocity.lerp(desiredVelocity,Math.min(1,dt*(forward?9:7)));
      const speed=walkVelocity.length();
      bobAmount+=(Math.min(1,speed/WALK_SPEED)-bobAmount)*Math.min(1,dt*8);
      if(!forward&&speed<.05){walkVelocity.set(0,0);if(bobAmount<.01){bobAmount=0;return turnVelocity!==0;}return true;}
      const x=T.MathUtils.clamp(walkPosition.x+walkVelocity.x*dt,-18,18);
      const z=T.MathUtils.clamp(walkPosition.z+walkVelocity.y*dt,-15,48);
      if(!blocked(x,walkPosition.z))walkPosition.x=x;else walkVelocity.x=0;
      if(!blocked(walkPosition.x,z))walkPosition.z=z;else walkVelocity.y=0;
      const previousStep=Math.floor(bobPhase/Math.PI);bobPhase+=dt*walkVelocity.length()*2*Math.PI/strideLength;
      if(Math.floor(bobPhase/Math.PI)!==previousStep){const onStairs=walkPosition.z>=8.4&&walkPosition.z<=13.9&&walkPosition.x<=1.4&&walkPosition.x>=-5.65;sound?.footstep(onStairs?'stair':'tile',speed/WALK_SPEED);}
      // Follow the flight approached from the current landing, including the visible lower stair.
      let elevation=0;const {x:px,z:pz}=walkPosition,eye=walkPosition.y;
      if(pz>=8.4&&pz<=13.9&&px<=1.4&&px>=-5.65){
        const lower=eye<3||(px< -2.55&&eye<7.5);
        if(pz>13.2)elevation=lower?-4.5:4.5;
        else if(px> -1.65)elevation=lower?-4.5-T.MathUtils.clamp((13.2-pz)/4.8*4.5,0,4.5):T.MathUtils.clamp((pz-8.4)/4.8*4.5,0,4.5);
        else if(px< -2.55)elevation=lower?-T.MathUtils.clamp((pz-8.4)/4.8*4.5,0,4.5):4.5+T.MathUtils.clamp((13.2-pz)/4.8*4.5,0,4.5);
      }
      walkPosition.y=T.MathUtils.lerp(walkPosition.y,eyeHeight+elevation,Math.min(1,dt*11));return true;
    }
    const boardRaycaster=new T.Raycaster();let boardTap=null;
    function pickBoardSwitch(e){
      if(view!=='inside'){return;}
      const bounds=renderer.domElement.getBoundingClientRect();
      openCardFor(pickAt((e.clientX-bounds.left)/bounds.width*2-1,-(e.clientY-bounds.top)/bounds.height*2+1));
    }
    const pointers=new Map();let previousPinch=0;
    stage.addEventListener('pointerdown',e=>{root.classList.add('exploring');stage.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);boardTap=pointers.size===1?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;previousPinch=0;});
    stage.addEventListener('pointermove',e=>{if(boardTap&&Math.hypot(e.clientX-boardTap.x,e.clientY-boardTap.y)>6)boardTap=null;const old=pointers.get(e.pointerId);if(!old)return;pointers.set(e.pointerId,[e.clientX,e.clientY]);if(pointers.size===2){const a=[...pointers.values()],d=Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1]);if(previousPinch&&d>0)distance=Math.max(15,Math.min(34,distance*previousPinch/d));previousPinch=d;}else if(camTween){return;}else if(pose&&observerView){observerAngle-=(e.clientX-old[0])*.005;}else if(interiorView()){view='inside';insideYaw-=(e.clientX-old[0])*.005;insidePitch=Math.max(-1.1,Math.min(1.4,insidePitch+(e.clientY-old[1])*.004));}else{theta-=(e.clientX-old[0])*.007;phi=Math.max(.025,Math.min(1.42,phi+(e.clientY-old[1])*.005));if(view!=='top')view='room';}draw();});
    function up(e){if(e.type==='pointerup'&&boardTap?.id===e.pointerId)pickBoardSwitch(e);boardTap=null;pointers.delete(e.pointerId);previousPinch=0;save();}stage.addEventListener('pointerup',up);stage.addEventListener('pointercancel',up);
    let wheelTimer;stage.addEventListener('wheel',e=>{e.preventDefault();distance=Math.max(15,Math.min(34,distance+e.deltaY*.015));draw();clearTimeout(wheelTimer);wheelTimer=setTimeout(save,250);},{passive:false});
    window.addEventListener('floor1:state',e=>{if(e.detail?.globals?.widgetState){restoreCircuits(e.detail.globals.widgetState.privateContent);const saved=e.detail.globals.widgetState.privateContent;const running=saved?.fanRunning;if(typeof running==='boolean')fanRunning=running&&!reducedMotion.matches;if(Number.isFinite(saved?.tvTilt))tvTilt=Math.max(0,Math.min(25,saved.tvTilt));if(Object.hasOwn(sofaPalettes,saved?.sofaColor))sofaColor=saved.sofaColor;const sync=saved?.interactions;if(sync){for(const d of doors)if(typeof sync.doors?.[d.id]==='boolean'){d.open=sync.doors[d.id];d.barrier.active=!d.open;}if(typeof sync.backTv==='boolean')backTvOn=sync.backTv;if(typeof sync.lamp==='boolean')lampOn=sync.lamp;if(typeof sync.frontLights==='boolean')floorExtension.setFrontLights(sync.frontLights);if(typeof sync.frontFan==='boolean')frontFanRunning=sync.frontFan&&!reducedMotion.matches;if(typeof sync.frontTv==='boolean')floorExtension.setTv(sync.frontTv);}draw();}});
    reducedMotion.addEventListener('change',e=>{if(e.matches){setAllFans(false);draw();}});
    // Animate only the requested moving fan, and pause when off-screen.
    let inView=true,lastFrame=0,acSwing=0;
    const visibilityObserver=new IntersectionObserver(entries=>{inView=entries[0].isIntersecting;});visibilityObserver.observe(stage);
    function animateFan(now){
      if(!root.isConnected){visibilityObserver.disconnect();resize.disconnect();liveMirrors.forEach(mirror=>mirror.dispose());floorExtension.dispose();URL.revokeObjectURL(videoURL);lighting.dispose();resident.dispose();roomEnvTarget?.dispose();envTarget.dispose();pmrem.dispose();sound?.dispose();return;}
      if(now-lastFrame>=1000/60-1){const dt=Math.min((now-lastFrame)/1000,.1);lastFrame=now;
        if(inView&&!document.hidden){
          frameDelta=dt;
          const tweening=animateCamera(dt),moving=walk(dt)||tweening,doorsMoving=animateDoors(dt),skyChanging=stepDayNight(dt),levelsMoving=animateLevels(dt),moversMoving=animateMovers(dt),fixturesMoving=floorExtension.animateFixtures(dt);
          if(levels.frontFan>0)floorExtension.animate(dt*levels.frontFan);
          if(levels.backFan>0){fanTime+=dt*levels.backFan;fanRotor.rotation.z=(fanRotor.rotation.z+dt*24*levels.backFan)%(Math.PI*2);fanYaw.rotation.y=-Math.PI/2+Math.sin(fanTime*.72)*.58;}
          if(levels.desk>0)for(const f of pcFans)f.rotor.rotation[f.axis]+=dt*30*levels.desk;
          if(movers.acVane.value>0){acSwing+=dt;acLouvers.forEach(l=>l.rotation.y=Math.sin(acSwing*.45)*.45*movers.acVane.value);}
          sound?.setFan(fanLoudness());sound?.setWater(waterLoudness());sound?.setAir(airLoudness());
          const z=camera.position.z;
          const animated=observerView||view!=='inside'||(z<7.3&&(levels.desk>0||movers.acVane.value>0||levels.backFan>0))||
            (z>18&&(levels.frontFan>0||floorExtension.isVideoPlaying()));
          if(dirty||blendCamera||moving||doorsMoving||skyChanging||levelsMoving||moversMoving||fixturesMoving||animated)render();
        }else{sound?.setFan(0);sound?.setWater(0);sound?.setAir(0);}
      }
      requestAnimationFrame(animateFan);
    }
    await loader.step(81,'Preparing textures');
    resizeScene();
    // Upload surfaces in other rooms as well. Frustum culling would normally
    // defer the upload until the first time a material appears on screen.
    const textures=new Set();
    scene.traverse(object=>{
      if(!object.material)return;
      for(const value of Object.values(object.material)){
        if(value?.isTexture&&!value.isVideoTexture&&!value.isRenderTargetTexture)textures.add(value);
      }
    });
    for(const map of textures)renderer.initTexture(map);
    await loader.step(86,'Compiling materials');
    await floorExtension.warmVideo();
    if(usePostProcessing)renderer.setRenderTarget(renderTarget);
    await renderer.compileAsync(scene,camera);
    renderer.setRenderTarget(null);
    await loader.step(91,'Rendering the first views');
    render();
    resident.actor.visible=false;
    captureRoomReflections();
    resident.actor.visible=true;
    await loader.step(95,'Preparing reflections');
    walkPosition.set(...presets.mirror.slice(0,3));insideYaw=0;insidePitch=-.16;
    render();
    chooseView('inside');
    render();
    await loader.step(98,'Finishing the walkthrough');
    resize.observe(stage);ready=true;
    await loader.reveal();
    requestAnimationFrame(animateFan);
  }catch(error){
    console.error(error);
    loader.fail('The room could not start. '+error.message);
  }
})();
