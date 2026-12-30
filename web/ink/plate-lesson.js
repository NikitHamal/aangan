// The hero: a textbook lying open, and the lesson on its pages standing up out of them. The water cycle, sea to cloud to river.
// `InkPress.tale` holds how awake each part is, 0 to 1. The page turns those up as the words are read aloud.
(({InkPress:P})=>{
  const {clamp,mix,step,rnd,noise,fbm,curve,tube,lathe,grid,join,bend,ball,slab,box,rod,move,rx,ry,rz,size,place,TAU,PI}=P.K,{sin,cos,abs,floor,hypot,pow,min,max,sqrt}=Math;
  const tale=P.tale={sun:1,vapour:1,cloud:1,rain:1,river:1,under:1};
  const TEXT={
    en:{title:'The water cycle',left:['The sun warms the sea,','and water turns to vapour.'],right:['The drops make a cloud,','and rain fills the river.']},
    ne:{title:'पानीको चक्र',left:['घामले समुद्र तताउँछ,','र पानी बाफ बन्छ।'],right:['थोपा मिलेर बादल बन्छ,','र वर्षाले खोला भर्छ।']},
  };
  const HALF=5.1,BACK=-2.15,CUT=.62,FRONT=2.6;            // half a spread, and where the pages, the land and its cut edge lie
  const leaf=s=>.16+.36*pow(sin(PI*pow(clamp(s),.5)),.9)*(1-.25*s);       // how the paper rises from the spine and falls to its edge
  const page=x=>leaf(abs(x)/HALF);
  const RIVER=curve([[3.05,-1.65],[2.5,-1.15],[2.75,-.7],[1.9,-.42],[1.35,-.72],[.7,-.45],[.35,-.1],[-.25,.02]],14);
  const toRiver=(x,z)=>{let b=9,at=0;for(let i=0;i<RIVER.length;i++){const d=hypot(x-RIVER[i][0],z-RIVER[i][1]);if(d<b){b=d;at=i;}}return[b,at/(RIVER.length-1)];};
  const SEA=.74,shore=z=>-.35+.28*sin(z*2.1+.4)+.1*sin(z*5.3);
  const land=(x,z)=>{
    const s=shore(z),in_=x-s,rise=step(0,1.5,in_),
      hills=.62*Math.exp(-pow((x-3.15)/1.25,2)-pow((z+1.7)/.85,2))+.36*Math.exp(-pow((x-1.35)/.95,2)-pow((z+1.85)/.6,2))+.2*Math.exp(-pow((x-4.4)/.8,2)-pow((z+.6)/.8,2));
    const [d,at]=toRiver(x,z),w=mix(.07,.24,at),bank=step(w*2.6,w*.9,d);
    return SEA+.05*step(-.02,.12,in_)+rise*(.12+hills)+.02*noise(x*5,z*5,3)*rise-bank*(.07+.1*hills*rise);
  };
  const isRiver=(x,z)=>{const[d,at]=toRiver(x,z);return d<mix(.07,.24,at)+.015*noise(x*9,z*9,5);};
  const wet=(x,z)=>x<shore(z)+.02||isRiver(x,z);
  // Pockets of water in the ground, seen where the land is cut.
  const POCKETS=[[1.25,.36,.2,.045],[2.2,.42,.34,.06],[3.3,.34,.26,.05],[4.15,.44,.2,.04],[.75,.46,.14,.035]];
  function build(S,{lang,tall}) {
    const T=TEXT[lang],font=n=>(lang==='ne'?P.NEPALI:'500 SIZEpx "Aangan Sans",sans-serif').replace('SIZE',n);
    S.cam=tall?{eye:[.2,5.6,12.2],to:[.03,1.45,-.1],lens:2.2,shift:[0,34]}:{eye:[.2,4.7,11.0],to:[.06,1.2,-.1],lens:1.62,shift:[0,2]};
    S.light=[-.75,1,.62];S.reach=6.6;S.shadow=1200;S.soft=1.5;S.ground=-.12;S.groundInk=0;S.ao=.55;S.sweep=.16;S.ambient=.38;S.key=.82;S.grain=.08;
    // Cover, the two blocks of paper, and the top leaves with their type.
    S.add(slab([[-HALF-.16,-.12],[HALF+.16,-.12],[HALF+.16,.02],[-HALF-.16,.02]],FRONT-BACK+.34,.03),{ink:1,tone:.62,spec:.3,tight:14,rim:.15},move(0,0,(BACK+FRONT)/2));
    const edge={ink:0,tone:1.02,edge:.5,tex:(t,u,v)=>t*(.72+.36*(((v*11)%1)>.38))};
    for(const s of[-1,1]) {
      const spine=n=>grid(n,8,(u,v)=>[s*u*HALF,mix(.02,page(u*HALF),v),FRONT],{});
      S.add(spine(48),edge);S.add(grid(12,8,(u,v)=>[s*HALF,mix(.02,page(HALF),v),mix(FRONT,BACK,u)]),edge);
    }
    const tw=1500,th=560,set=(rows,head)=>P.setType(S,tw,th,g=>{g.textAlign='left';g.fillStyle='#000';if(head){g.font=font(lang==='ne'?124:118);g.fillText(T.title,60,130);}
      g.font=font(lang==='ne'?92:86).replace('500','400');rows.forEach((r,i)=>g.fillText(r,60,(head?290:160)+i*132));});
    const L=set(T.left,true),R=set(T.right,false);
    const paper=(mask)=>({ink:0,tone:1.13,edge:.6,glint:0,tex:(t,u,v,X,Y,Z)=>{const q=(Z-CUT-.02)/(FRONT-CUT-.1),k=mask(u,q);return k>.42?.06:t*(.97+.04*noise(X*3,Z*3,2))*(1-.22*step(.5,0,abs(X)));}});
    S.add(grid(70,30,(u,v)=>{const x=mix(-HALF,-.02,u);return[x,page(x),mix(FRONT,BACK,v)];}),{...paper(L)});
    S.add(grid(70,30,(u,v)=>{const x=mix(.02,HALF,u);return[x,page(x),mix(FRONT,BACK,v)];}),{...paper(R)});
    // The land and the sea, one sheet, and the wall where it is cut.
    const X0=-HALF+.28,X1=HALF-.28,top=(x,z)=>x<shore(z)?SEA+.012*sin(x*7+z*11):land(x,z);
    const skin=(t,u,v,X,Y,Z)=>{if(X<shore(Z)+.02)return t*1.05+.16*step(.45,.75,noise(X*2.2+3,Z*9,11))-.1*step(.2,.8,noise(X*1.1,Z*5,4));if(isRiver(X,Z))return t*1.15+.14*noise(X*7,Z*12,6);return t*(.86+.24*noise(X*9,Z*13,8))-.12*step(.09,0,X-shore(Z));};
    S.add(grid(190,74,(u,v)=>{const x=mix(X0,X1,u),z=mix(CUT,BACK+.1,v);return[x,top(x,z),z];}),{ink:(u,v,X,Y,Z)=>wet(X,Z)?0:X<shore(Z)+.13?3:2,tone:.82,spec:.1,tight:10,edge:.7,line:.1,tex:skin,glint:.22});
    const soil=(x,z)=>(u,v)=>0;
    S.add(grid(190,26,(u,v)=>{const x=mix(X0,X1,u);return[x,mix(page(x),top(x,CUT),v),CUT];}),{edge:.5,tone:.9,ink:(u,v,X,Y)=>X<shore(CUT)-.04+.55*(SEA-Y)?0:pocket(X,Y)?0:v>.86?2:3,
      tex:(t,u,v,X,Y)=>{if(X<shore(CUT)-.04+.55*(SEA-Y))return .5+.35*v+.1*noise(X*3,Y*14,4);if(pocket(X,Y))return .42;return t*(.66+.3*v+.16*(((Y*13+.5*noise(X*1.6,Y*3,9))%1)>.5))+.1*noise(X*14,Y*22,3);}});
    function pocket(x,y){return POCKETS.some(([a,b,w,h])=>pow((x-a)/w,2)+pow((y-b)/h,2)<1+.35*noise(x*9,y*20,7));}
    for(const s of[X0,X1])S.add(grid(30,6,(u,v)=>{const z=mix(CUT,BACK+.1,u);return[s,mix(page(s),top(s,z),v),z];}),{ink:s<0?0:3,tone:s<0?.5:.7,edge:.6});
    // Trees, a house with its light on, and somebody reading under the tree.
    const crown=(x,z,r,k=0)=>{const y=land(x,z);S.add(tube([[x,y-.05,z,.035*r/.3],[x+.02,y+r*1.1,z,.024*r/.3]],null,7),{ink:3,tone:.38,edge:.6});
      S.add(grid(30,18,(u,v)=>{const a=u*TAU,b=(v-.5)*PI,q=r*(1+.2*noise(cos(a)*2.2+x*7,sin(b)*2.6+sin(a)*2+z,3+k));return[x+q*cos(b)*cos(a),y+r*1.75+q*.92*sin(b),z-q*cos(b)*sin(a)];},{loopU:true}),{ink:2,tone:.6,edge:.8,tex:(t,u,v,X,Y,Z)=>t*(.72+.5*noise(X*15,Y*15+Z*9,5)),rim:.1});};
    [[.75,-1.35,.3],[1.18,-1.5,.24],[4.35,-.15,.36],[3.75,-1.05,.25],[4.6,-1.25,.3],[2.05,-1.75,.26],[.4,-1.75,.22],[1.75,.18,.2],[4.05,-1.75,.27]].forEach(([x,z,r],i)=>crown(x,z,r,i));
    const hx=2.78,hz=.02,hy=land(hx,hz)-.03,H=[ry(-.32),move(hx,hy,hz)];
    S.add(box(.78,.4,.5,.01),{ink:1,tone:.62,edge:1,tex:(t,u,v)=>v<.3?t*.72:t},move(0,.2,0),...H);S.add(box(.785,.2,.505),{ink:3,tone:1.12,edge:.6},move(0,.3,0),...H);
    S.add(slab([[-.36,0],[0,.3],[.36,0]],.92,.01),{ink:0,tone:.5,edge:1,tex:(t,u,v)=>t*(.75+.4*(((u*16)%1)>.5))},ry(PI/2),move(0,.39,0),...H);
    S.add(box(.12,.24,.02),{ink:0,tone:.2},move(-.12,.12,.255),...H);for(const q of[.18])S.add(box(.13,.12,.02),{ink:3,tone:1.6,flat:1,edge:.8},move(q,.24,.255),...H);
    const boat=[ry(.5),move(-2.55,SEA+.02,-.15)];
    S.add(grid(30,8,(u,v)=>{const a=mix(-1,1,u),w=.13*(1-pow(abs(a),2.6)),b=(v-.5)*PI;return[a*.42,.1+.1*a*a-(.13*cos(b))*(1-.6*a*a),w*sin(b)];}),{ink:1,tone:.55,edge:1},...boat);
    S.add(rod([0,.05,0],[0,.72,0],.012,6),{ink:0,tone:.3,edge:.5},...boat);S.add(grid(12,12,(u,v)=>[.03+.34*u*(1-v),.16+.52*v,.09*sin(PI*u)*(1-v)]),{ink:3,tone:1.25,edge:1},...boat);
    // The sun and the cloud move, so they are printed again when they do.
    const sunAt=tall?[-2.95,3.55,-1.3]:[-3.7,2.95,-1.3],cloudAt=tall?[1.7,3.5,-.9]:[1.75,2.95,-.9],sun=ball(tall?.56:.52,36),puffs=[[0,.02,0,.54],[.5,.0,.05,.44],[-.52,-.02,.04,.42],[.98,-.12,0,.3],[-1.0,-.14,0,.28],[1.28,-.2,0,.17],[-1.3,-.22,0,.16],[.26,.34,-.05,.4],[-.24,.3,0,.36],[.66,.24,-.1,.3],[-.62,.2,-.1,.28],[.05,-.1,.26,.38],[.7,-.16,.18,.28],[-.66,-.17,.18,.27]];
    const gold={ink:3,tone:1.0,spec:.35,tight:6,rim:.15,tex:(t,u,v)=>t*.9+.16},fluff={ink:0,tone:1.1,rim:.05,edge:.55,fill:.34,line:.42,tex:(t,u,v,X,Y,Z)=>t*.86+.1+.06*noise(X*6,Y*6,2)};
    const lump=[...Array(5)].map((_,n)=>join(puffs.map(([x,y,z,r],i)=>bend(ball(r*step(-.1,1,(n+1)/4-.06*(i%4))*1.0+.001,18),move(x,y,z)))));
    const drift=t=>P.calmTale?0:Math.round(sin(t*.23)*14)/14*.16;
    const level=()=>Math.round(tale.cloud*4);
    S.movingKey=t=>[Math.round(tale.sun*10),level(),drift(t)].join();
    S.moving=t=>{const o=[[sun,gold,size(mix(.55,1,tale.sun)),move(sunAt[0],sunAt[1]-(1-tale.sun)*.35,sunAt[2])]],n=level();if(n)o.push([lump[n],fluff,size(mix(.6,1,n/4)),move(cloudAt[0]+drift(t),cloudAt[1],cloudAt[2])]);return o;};
    let sunP=null,rad=0,flow=null;
    const f=v=>max(0,v);
    S.live=(g,t,k)=>{const{dotAt}=k,dk=S.dark,D=tall?6:5;
      if(!sunP){sunP=S.project(sunAt);const rim=S.project([sunAt[0]+.52,sunAt[1],sunAt[2]]);rad=hypot(rim[0]-sunP[0],rim[1]-sunP[1]);flow=RIVER.map(([x,z])=>S.project([x,land(x,z)+.04,z]));}
      // Rays, in short rows of dots that breathe outwards.
      if(tale.sun>.05)for(let i=0;i<18;i++){const a=i/18*TAU+t*.05;for(let j=0;j<4;j++){const p=(j+((t*.7)%1))/4,r=rad*(mix(.62,1,tale.sun))+14+p*(i%2?34:54);dotAt(sunP[0]+r*cos(a),sunP[1]+(1-tale.sun)*20+r*sin(a),D,{ink:i%3?'amber':'red',level:dk?3:i%3?3:2,alpha:tale.sun*sin(PI*p)*.95});}}
      // Vapour leaves the sea in wavering columns and leans towards the cloud.
      if(tale.vapour>.03)for(let i=0;i<46;i++){const ph=(t*.085*(1+.3*rnd(i,3))+rnd(i,1))%1,x0=mix(-4.5,-.6,rnd(i,2)),z=mix(-1.7,.3,rnd(i,4)),y=SEA+ph*(cloudAt[1]-SEA+.25),x=x0+.12*sin(t*.9+i+ph*7)+pow(ph,2.1)*(cloudAt[0]-.6-x0)*.82,q=S.project([x,y,z]);dotAt(q[0],q[1],D+(1-ph)*2,{ink:i%5===0?'pink':'blue',level:dk?3:2+(i%2),alpha:tale.vapour*min(1,ph*7)*pow(1-ph,.45)});}
      // Rain falls from the cloud onto the hills.
      if(tale.rain>.03)for(let i=0;i<60;i++){const ph=(t*(.62+.2*rnd(i,2))+rnd(i,1))%1,x=cloudAt[0]+drift(t)+mix(-1.05,1.05,rnd(i,3)),z=mix(-1.5,-.5,rnd(i,4)),y=mix(cloudAt[1]-.42,land(clamp(x,.3,4.4),z)+.05,ph),q=S.project([x-.12*ph,y,z]);for(let j=0;j<3;j++)dotAt(q[0]+j*1.1,q[1]-j*(D+1),D-1,{ink:'blue',level:dk?3:j?2:1,alpha:tale.rain*min(1,ph*9)*(ph>.96?.4:1)*(1-j*.22)});}
      // The river carries light down to the sea.
      if(tale.river>.03)for(let i=0;i<26;i++){const ph=(t*.11+i/26)%1,q=flow[min(flow.length-1,floor(ph*flow.length))];if(q)dotAt(q[0]+3*sin(i*7),q[1]+2*sin(i*3+t*2),mix(3.4,6.4,ph),{ink:'blue',level:dk?5:5,alpha:tale.river*min(1,ph*8)*min(1,(1-ph)*8)});}
      for(let i=0;i<34;i++){const x=mix(-4.6,-.7,rnd(i,11)),z=mix(-1.9,.4,rnd(i,12)),q=S.project([x,SEA+.03,z]),a=pow(f(sin(t*.8+i*2.1)),3);for(let j=0;j<3;j++)dotAt(q[0]+j*7,q[1],4,{ink:'blue',level:5,alpha:a*(dk?.8:.95)});}
      // Water sinks to the pockets in the ground.
      if(tale.under>.03)for(let i=0;i<20;i++){const p=POCKETS[i%5],ph=(t*.2+rnd(i,21))%1,x=p[0]+p[2]*1.4*(rnd(i,22)-.5),q=S.project([x,mix(land(x,CUT)-.06,p[1],ph),CUT+.02]);dotAt(q[0],q[1],D-.5,{ink:'blue',level:dk?4:1,alpha:tale.under*sin(PI*ph)});}
    };
  }
  for(const lang of['en','ne'])for(const tall of[false,true])P.define(`lesson:${lang}${tall?':tall':''}`,{w:tall?860:1440,h:tall?640:610,faces:[500],still:7.2,build:S=>build(S,{lang,tall})});
})(globalThis);
