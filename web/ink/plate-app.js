// The app's own pictures: three textbook covers, and three things you can bring to be read.
(({InkPress:P})=>{
  const {clamp,mix,step,rnd,noise,curve,tube,lathe,grid,join,bend,ball,slab,box,rod,move,rx,ry,rz,size,place,TAU,PI}=P.K,{sin,cos,abs,floor,pow,min,max,hypot}=Math;
  const W=720,H=640,round=(w,h,r,n=6)=>[[1,1],[-1,1],[-1,-1],[1,-1]].flatMap(([a,b],q)=>[...Array(n+1)].map((_,i)=>{const t=(q+i/n)*PI/2;return[a*(w/2-r)+r*cos(t),b*(h/2-r)+r*sin(t)];}));
  const def=(name,ground,build)=>P.define(name,{w:W,h:H,still:5.2,build(S){S.cam={eye:[-2.2,3.6,10],to:[0,1.35,0],lens:3.1,shift:[0,0]};S.light=[-.6,1,.7];S.reach=4;S.ground=0;S.groundInk=ground;S.ao=.55;S.sweep=.3;build(S);}});
  const puff=(S,list,mat,...ops)=>S.add(join(list.map(([x,y,z,r])=>bend(ball(r,18),move(x,y,z)))),mat,...ops);
  const print=(S,w,h,draw)=>P.setType(S,w,h,g=>{g.textAlign='left';draw(g);});

  // The water cycle: a pond, a cloud that rains into it, and the sun behind.
  def('c-water',0,S=>{
    S.cam.to=[0,1.55,0];
    const rim=a=>1+.05*sin(a*3+1)+.03*sin(a*5);
    S.add(grid(72,16,(u,v)=>{const a=u*TAU,q=v*PI*.5,r=2.35*rim(a)*(1+.07*sin(q*2));return[r*cos(a)*(v<1?1:.9),.34*(1-v)+(v>.98?0:0),r*.72*sin(-a)];},{loopU:true}),{ink:2,tone:.62,edge:.6});
    S.add(grid(72,12,(u,v)=>{const a=u*TAU,r=2.35*rim(a)*v;return[r*cos(a),.34+.05*step(.8,1,v),-r*.72*sin(a)];},{loopU:true}),{ink:2,tone:.8});
    S.add(grid(72,24,(u,v)=>{const a=u*TAU,r=2.0*rim(a)*v;return[r*cos(a),.41,-r*.72*sin(a)];},{loopU:true}),{ink:0,tone:.62,spec:.6,tight:30,tex:(t,u,v)=>t+.2*pow(max(0,sin(v*26+sin(u*TAU*2))),6)});
    S.add(ball(.78,40),{ink:3,tone:1,spec:.2,edge:.8,rim:.2},move(-1.35,2.75,-.9));
    for(let i=0;i<12;i++){const a=i/12*TAU;S.add(slab(round(.34,.12,.05,3),.1,.02),{ink:3,tone:.9,edge:.7},rz(a),move(-1.35+1.12*cos(a),2.75+1.12*sin(a),-.9));}
    puff(S,[[-.95,0,0,.5],[-.35,.28,.05,.66],[.4,.36,0,.74],[1.05,.05,0,.56],[.1,-.08,.18,.62],[.65,-.08,.15,.55],[-.5,-.12,.14,.5]],{ink:0,tone:1.12,edge:.85,spec:.05},move(.55,2.72,.2));
    for(let i=0;i<20;i++){const x=mix(-.55,1.6,rnd(i,1)),y=mix(.75,1.95,rnd(i,2)),z=mix(-.35,.65,rnd(i,3));S.add(lathe([[0,-.13],[.06,-.09],[.068,-.03],[.03,.09],[0,.17]],14),{ink:0,tone:.36,spec:.7,tight:20},move(x,y,z));}
    for(const[x,z,h]of[[-1.9,.9,.8],[-1.7,1.05,1.05],[-1.5,1.12,.7],[1.75,.95,.75],[1.95,.8,1.0]]){S.add(tube([[x,.3,z,.03],[x+.04,.3+h*.6,z,.026],[x+.1,.3+h,z,.012]],null,6),{ink:2,tone:.45});if(h>.95)S.add(ball(.08,12),{ink:1,tone:.5},size(1,2.3,1),move(x+.08,.2+h,z));}
  });

  // Sudurpashchim: a boat on the Mahakali, and the grass of Shuklaphanta.
  def('c-place',2,S=>{
    S.cam.to=[0,1.2,0];
    S.add(grid(60,40,(u,v)=>{const x=(u-.5)*5.4,z=(v-.5)*3.4;return[x,.12+.05*sin(z*5+x*.8)+.03*sin(x*3-z*2),z];}),{ink:0,tone:.62,spec:.55,tight:24,tex:(t,u,v)=>t+.22*pow(max(0,sin(v*34+3*sin(u*9))),8),hole:(u,v)=>abs(v-.5)>.5-.05*sin(u*9+1)-.1*pow(abs(u*2-1),3)});
    const B=[ry(-.28),rz(.02),move(.05,.08,.25)],hull=(u,v)=>{const x=(u-.5)*4,k=pow(sin(PI*clamp(u,.001,.999)),.55),a=mix(-PI/2,PI/2,v);return[x,.62+.42*pow(abs(u*2-1),2.6)-.62*k*cos(a),.62*k*sin(a)];};
    S.add(grid(60,20,hull),{ink:3,tone:.62,spec:.2,edge:.7,tex:(t,u,v)=>t*(.72+.36*(((v*9)%1)>.16))},...B);
    for(const s of[0,1])S.add(tube([...Array(41)].map((_,i)=>hull(mix(.01,.99,i/40),s)),.055,8),{ink:1,tone:.6,spec:.3},...B);
    for(const x of[-.85,.1,1.0])S.add(box(.3,.05,1.02,.01),{ink:3,tone:.95},move(x,.6,0),...B);
    S.add(rod([-.6,.4,.75],[1.45,2.2,1.25],.04,8),{ink:3,tone:.55},...B);S.add(slab(round(.3,.72,.13),.05,.01),{ink:1,tone:.62},rz(-.85),move(-.78,.26,.72),...B);
    for(let i=0;i<54;i++){const far=i<40,x=far?mix(-2.6,2.6,rnd(i,1)):mix(-2.7,-1.7,rnd(i,1)),z=far?-1.45+.5*(rnd(i,2)-.5):1.1+.4*rnd(i,2),h=(far?1.5:.95)*(.55+.6*rnd(i,3)),l=.35*(rnd(i,4)-.4);S.add(tube([[x,.05,z,.034],[x+l*.4,h*.6,z,.028],[x+l,h,z,.008]],null,5),{ink:i%5===0?3:2,tone:.42+.35*rnd(i,5),edge:.4});if(i%6===1)S.add(ball(.07,10),{ink:3,tone:.85},size(.9,2.6,.9),rz(-l*.6),move(x+l,h+.1,z));}
    S.add(ball(.62,36),{ink:1,tone:.86,edge:.8,rim:.2},move(1.35,2.75,-2));
    for(const[x,y,s]of[[-.9,2.75,.3],[-.35,3.05,.22],[-1.45,3.05,.2]])S.add(tube([[x-s,y+s*.45,-.6,.012],[x-s*.4,y+s*.5,-.6,.035],[x,y,-.6,.045],[x+s*.4,y+s*.5,-.6,.035],[x+s,y+s*.4,-.6,.012]],null,6),{ink:0,tone:.3,edge:.4});
  });

  // Fractions: one flatbread in four equal parts, and one part taken.
  def('c-parts',3,S=>{
    S.cam={eye:[-1.6,7.2,8],to:[.05,.75,.1],lens:3.0,shift:[0,0]};
    S.add(lathe([[0,.04],[1.95,.04],[2.25,.22],[2.32,.3],[2.25,.33],[1.95,.14],[0,.14]],90),{ink:0,tone:.84,shine:.5,spec:.6,tight:26,rim:.15});
    const spots=(x,z)=>{let v=0;for(let i=0;i<34;i++){const a=rnd(i,7)*TAU,r=1.6*Math.sqrt(rnd(i,8)),q=.07+.13*rnd(i,9);v=max(v,1-step(q*.5,q,hypot(x-r*cos(a),z-r*sin(a))));}return v;};
    const part=(q,...ops)=>{const o=.02;S.add(grid(26,18,(u,v)=>{const a=(q+mix(o,1-o,u))*PI/2,r=1.72*v*(1+.018*sin(a*11));return[r*cos(a),.31+.05*noise(r*2+q,a*3,4)-.1*step(.93,1,v),-r*sin(a)];}),{ink:3,tone:.98,edge:.8,spec:.08,tex:(t,u,v)=>{const a=(q+mix(o,1-o,u))*PI/2,r=1.72*v;return t*(1-.62*spots(r*cos(a),r*sin(a)));}},...ops);
      S.add(grid(26,3,(u,v)=>{const a=(q+mix(o,1-o,u))*PI/2,r=1.72*(1+.018*sin(a*11));return[r*cos(a),mix(.22,.05,v)+.12*(1-v)*.4,-r*sin(a)];}),{ink:3,tone:.62},...ops);
      for(const e of[o,1-o])S.add(grid(12,2,(u,v)=>{const a=(q+e)*PI/2,r=1.72*u;return[r*cos(a),mix(.3,.06,v),-r*sin(a)];}),{ink:3,tone:.6},...ops);};
    part(1,move(0,.08,0));part(2,move(0,.08,0));part(3,move(0,.08,0));part(0,rz(.2),rx(.16),move(.62,.72,-.5));
    S.add(lathe([[0,.02],[.42,.02],[.5,.12],[.62,.62],[.66,.64],[.6,.66],[.46,.16],[0,.12]],50),{ink:1,tone:.72,spec:.4,rim:.2},move(-2.0,.05,1.75));S.add(grid(30,6,(u,v)=>[.56*v*cos(u*TAU),.5+.06*(1-v)+.03*noise(v*5,u*9),-.56*v*sin(u*TAU)],{loopU:true}),{ink:2,tone:.7},move(-2.0,.05,1.75));
  });

  // A phone held over a lesson. What it sees is already text.
  P.define('b-scan',{w:900,h:600,still:5.2,build(S){
    S.cam={eye:[-1.6,4.6,8.6],to:[.05,1.2,.1],lens:2.35,shift:[0,-34]};S.light=[-.55,1,.5];S.reach=4.4;S.ground=0;S.groundInk=3;S.ao=.55;S.sweep=.3;
    const lines=(g,x,y,w,gap,n,h)=>{for(let i=0;i<n;i++)g.fillRect(x,y+i*gap,w*[1,.93,.98,.84,.55,1,.9,.96,.5][i],h);};
    const page=print(S,900,620,g=>{g.fillRect(60,64,430,52);lines(g,60,176,760,54,8,15);}),lift=(u,v)=>.05+.22*pow(sin(PI*pow(u,.6)),.9)*(1-.3*u);
    for(const s of[-1,1])S.add(grid(50,20,(u,v)=>[s*(.02+2.95*u),lift(u,v),mix(1.7,-1.7,v)]),{ink:0,tone:1.12,edge:.7,tex:(t,u,v)=>page(s<0?1-u:u,1-v)>.42?.12:t*(1-.25*step(.12,0,u))},ry(.08),move(-.15,0,.1));
    S.add(box(6.1,.1,3.7,.02),{ink:3,tone:.7,spec:.3},ry(.08),move(-.15,0,.1));
    const G=[rx(-1.02),ry(.2),rz(.05),move(.75,1.72,.45)];S.add(slab(round(1.72,3.1,.26),.16,.04),{ink:0,tone:.3,shine:.5,spec:.7,tight:28,rim:.2},...G);
    const seen=print(S,600,1120,g=>{g.fillRect(56,96,330,54);lines(g,56,214,480,54,8,16);});
    S.add(grid(1,1,(u,v)=>[(u-.5)*1.54,(.5-v)*2.88,.086]),{ink:(u,v)=>v>.62?1:v>.26&&v<.42?3:0,tone:1.2,flat:1,edge:.8,cast:false,tex:(t,u,v)=>{const d=hypot((u-.5)*.55,v-.85);return d<.06?.45:d<.075?.0:d<.085?.6:v>.72?t:seen(u,v)>.4?.12:v>.26&&v<.42?.98:t;}},...G);
  }});

  // A photo, a PDF, a file: a small heap of papers under a clip.
  def('b-file',4,S=>{
    S.cam.to=[0,1.5,0];
    const text=print(S,520,700,g=>{g.fillRect(60,70,300,40);for(let i=0;i<9;i++)g.fillRect(60,160+i*50,[400,380,400,350,220,400,380,300,180][i],15);});
    const land=(u,v)=>{const x=u,y=v,hill=.62-.1*sin(x*5+.6)-.05*sin(x*11);return y>hill?2:hypot((x-.72)*1.1,y-.27)<.12?3:0;};
    const sheet=(w,h,mat,...ops)=>{S.add(slab(round(w,h,.07,4),.07,.015),{ink:0,tone:1.08,edge:.85},...ops);S.add(grid(1,1,(u,v)=>[(u-.5)*(w-.06),(.5-v)*(h-.06),.05]),mat,...ops);};
    sheet(2.1,2.75,{ink:0,flat:.6,tone:1.12,cast:false,tex:(t,u,v)=>text(u,v)>.4?.2:t},rx(-.2),rz(.14),move(-.75,1.55,-.35));
    sheet(2.2,1.75,{ink:(u,v)=>u<.06||u>.94||v<.07||v>.86?0:land((u-.06)/.88,(v-.07)/.79),flat:.5,tone:1,cast:false,tex:(t,u,v)=>u<.06||u>.94||v<.07||v>.86?1.15:[.72,0,.62,.95][land((u-.06)/.88,(v-.07)/.79)]},rx(-.3),rz(-.12),move(.72,1.12,.55));
    S.add(slab([[-.9,-1.2],[.9,-1.2],[.9,.72],[.42,1.2],[-.9,1.2]],.07,.015),{ink:4,tone:.74,spec:.2},rx(-.12),rz(-.09),move(1.05,1.85,-.95));
    S.add(tube(curve([[-.13,-.3,0],[-.13,.3,0],[0,.43,0],[.13,.3,0],[.13,-.42,0],[.02,-.54,0],[-.07,-.42,0],[-.07,.2,0]],8),.032,8),{ink:1,tone:.62,spec:.6,tight:20},rx(-.2),rz(.14),move(-1.1,2.85,-.1));
  });

  // Something from the web: the morning paper, folded.
  def('b-link',0,S=>{
    S.cam.to=[0,1.3,0];
    const page=print(S,900,760,g=>{g.fillRect(60,50,780,84);g.fillRect(60,156,780,8);g.fillRect(60,200,360,190);for(let c=0;c<2;c++)for(let i=0;i<(c?11:6);i++)g.fillRect(60+c*410,(c?200:420)+i*46,i%5===4?230:360,14);});
    const R=[ry(.16)];
    for(let k=0;k<3;k++)S.add(grid(60,16,(u,v)=>{const x=(u-.5)*4.2,y=(1-v)*2.6;return[x+.02*k,y+.06,.22-.62*pow(1-v,1.25)+.1*sin(u*PI)*.8-.07*k-.18*cos((u-.5)*2.4)+.18];}),{ink:0,tone:k?.7:1.12,edge:.75,tex:(t,u,v)=>!k&&page(u,v)>.42?.16:t},...R);
    S.add(grid(40,10,(u,v)=>{const x=(u-.5)*4.2,a=v*PI;return[x,.1+.1*sin(a)*.8,.5+.34*(1-cos(a))*.5+.1*sin(u*PI)*.8];}),{ink:0,tone:.95},...R);
    S.add(grid(60,14,(u,v)=>[(u-.5)*4.15,.06+.03*sin(u*7),.55+v*1.05]),{ink:0,tone:1.05,edge:.7,tex:(t,u,v)=>{const c=(u*3)%1;return c>.09&&c<.91&&((v*7)%1)<.34?.25:t;}},...R);
    const g0=[size(1),move(1.55,.92,1.25)];S.add(ball(.86,48),{ink:0,tone:.56,spec:.6,tight:22,rim:.2,tex:(t,u,v,X,Y,Z)=>{const n=noise(u*9+2,v*5,3)+.4*noise(u*20,v*11,8);return n>.12?1.05:t;}},...g0);
    S.add(tube([...Array(49)].map((_,i)=>[1.02*cos(i/48*TAU),1.02*sin(i/48*TAU),0]),.035,8,{closed:true}),{ink:1,tone:.7,spec:.4},ry(.5),rz(-.4),...g0);
  });

  // Your own words: a notebook and a pencil in the middle of a line.
  def('b-write',2,S=>{
    S.cam={eye:[-2.2,5.2,9],to:[0,1.05,0],lens:3.1,shift:[0,0]};
    const line=print(S,900,700,g=>{g.lineWidth=17;g.lineCap='round';g.strokeStyle='#000';for(let r=0;r<3;r++){g.beginPath();const y=210+r*125,to=r===2?430:800;for(let x=110;x<=to;x+=6){const q=y+30*Math.sin(x*.075+r)*Math.sin(x*.021+r*2);x===110?g.moveTo(x,q):g.lineTo(x,q);}g.stroke();}});
    const B=[ry(.24)];
    S.add(slab(round(4.0,3.0,.18),.12,.03),{ink:2,tone:.6,spec:.25},rx(-PI/2),move(0,.07,0),...B);
    S.add(slab(round(3.8,2.8,.14),.2,.02),{ink:0,tone:1.0},rx(-PI/2),move(.03,.22,0),...B);
    S.add(grid(40,30,(u,v)=>[(u-.5)*3.75+.03,.335+.1*pow(u,5)*(1-v),(v-.5)*2.75]),{ink:(u,v)=>line(u,v)>.4?1:0,tone:1.12,edge:.7,tex:(t,u,v)=>line(u,v)>.4?.34:((v*5.6+.33)%1)<.05?.7:t},...B);
    for(let i=0;i<11;i++)S.add(tube([...Array(17)].map((_,j)=>[-1.88+.14*cos(j/16*TAU),.3+.17*sin(j/16*TAU),-1.2+i*.24]),.022,6),{ink:0,tone:.5,spec:.7,tight:24},...B);
    const p=[bend(lathe([[0,0],[.035,.09],[.05,.11],[.15,.42]],6),I()),bend(lathe([[.15,.42],[.16,2.9]],6),I()),bend(lathe([[.17,2.9],[.17,3.12]],24),I()),bend(lathe([[.165,3.12],[.165,3.4],[.1,3.5],[0,3.52]],24),I())],M=[rz(-.72),rx(-.34),move(.02,.38,.42)];
    S.add(p[0],{ink:3,tone:1.05,tex:(t,u,v)=>v<.36?.12:t},...M);S.add(p[1],{ink:3,tone:.82,spec:.4,tight:18},...M);S.add(p[2],{ink:0,tone:.85,shine:.6,spec:.6},...M);S.add(p[3],{ink:4,tone:.75},...M);
  });
  function I(){return[1,0,0,0,0,1,0,0,0,0,1,0];}
})(globalThis);
