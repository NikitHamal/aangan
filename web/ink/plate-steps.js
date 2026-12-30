// Four pictures for what a page goes through: photographed, asked about, read back, remembered.
(({InkPress:P})=>{
  const {clamp,mix,step,rnd,noise,curve,tube,lathe,grid,join,bend,ball,slab,box,rod,move,rx,ry,rz,size,place,TAU,PI}=P.K,{sin,cos,abs,floor,pow,min}=Math,{sky,word}=P.parts,{petal,veins}=P.flora;
  const face=(lang,n,w=500)=>(lang==='ne'?P.NEPALI:'500 SIZEpx "Aangan Sans",sans-serif').replace('500',w).replace('SIZE',n);
  const round=(w,h,r,n=6)=>[[1,1],[-1,1],[-1,-1],[1,-1]].flatMap(([a,b],q)=>[...Array(n+1)].map((_,i)=>{const t=(q+i/n)*PI/2;return[a*(w/2-r)+r*cos(t),b*(h/2-r)+r*sin(t)];}));
  const W=1200,H=640;
  const both=(name,build)=>{for(const lang of['en','ne'])P.define(name+':'+lang,{w:W,h:H,faces:[500],still:5.2,build:S=>build(S,lang)});};

  // A phone held over a page. What it sees is already text.
  both('capture',(S,lang)=>{
    const L=lang==='ne'?['पानीको चक्र','घामले तताएपछि','पानी बाफ बन्छ।']:['The water cycle','The sun warms it,','it turns to vapour.'];
    S.cam={eye:[-1.6,4.6,8.6],to:[.0,1.15,.1],lens:2.0,shift:[0,0]};S.light=[-.55,1,.5];S.reach=5;S.ground=0;S.groundInk=0;S.ao=.55;S.sweep=.4;
    const page=P.setType(S,900,620,g=>{g.textAlign='left';g.font=face(lang,86);g.fillText(L[0],60,90);for(let i=0;i<7;i++)g.fillRect(60,190+i*56,[760,700,770,640,760,720,420][i],15);});
    const lift=(u,v)=>.05+.22*pow(sin(PI*pow(u,.6)),.9)*(1-.3*u);
    for(const s of[-1,1])S.add(grid(50,20,(u,v)=>[s*(.02+3.3*u),lift(u,v),mix(1.7,-1.7,v)]),{ink:0,tone:1.12,edge:.7,glint:0,tex:(t,u,v)=>{const a=s<0?1-u:u;return page(a,1-v)>.42?.1:t*(1-.25*step(.12,0,u));}},ry(.08),move(-.2,0,.1));
    S.add(box(6.9,.1,3.7,.02),{ink:2,tone:.6,spec:.3},ry(.08),move(-.2,0,.1));
    const G=[rx(-1.02),ry(.2),rz(.05),move(.95,1.72,.45)],shell={ink:0,tone:.3,shine:.5,spec:.7,tight:28,rim:.2};
    S.add(slab(round(1.72,3.1,.26),.16,.04),shell,...G);
    const scr=P.setType(S,600,1120,g=>{g.textAlign='left';g.font=face(lang,lang==='ne'?84:66);g.fillText(L[0],46,250);g.font=face(lang,lang==='ne'?70:54,400);g.fillText(L[1],46,410);g.fillText(L[2],46,500);g.fillRect(46,600,460,14);g.fillRect(46,660,400,14);g.fillRect(46,720,300,14);g.beginPath();g.arc(300,940,76,0,7);g.fill();});
    S.add(grid(1,1,(u,v)=>[(u-.5)*1.54,(.5-v)*2.88,.086]),{ink:(u,v)=>v>.75?1:0,tone:1.2,flat:1,edge:.8,cast:false,tex:(t,u,v)=>scr(u,v)>.4?(v>.75?.42:.1):t},...G);
    // The corners that find the page.
    const at=(x,z)=>S.project([x,.42,z]);
    S.live=(g,t,k)=>{const{dotAt,type}=k,p=.5+.5*sin(t*1.6),m=.06*p;
      for(const[x,z,a,b]of[[-3.5,-1.6,1,1],[-3.75,1.6,1,-1]])for(let i=0;i<7;i++){for(const q of[[x-a*m+a*i*.09,z-b*m],[x-a*m,z-b*m+b*i*.09]]){const o=at(...q);dotAt(o[0],o[1],6,{ink:'red',level:S.dark?3:2});}}
      sky(g,t,k,[[80,120,'+'],[180,60,'·'],[1080,90,'*'],[1130,330,'+'],[60,420,'·'],[960,60,'·']]);};
  });

  // The word itself, solid, and doing what it means.
  both('word',(S,lang)=>{
    S.cam={eye:[-1.5,2.5,9],to:[0,1.3,0],lens:2.3,shift:[0,20]};S.light=[-.5,1,.75];S.reach=5;S.ground=0;S.groundInk=4;S.ao=.55;S.sweep=.35;
    const mask=P.setType(S,1500,520,g=>{g.font=lang==='ne'?face(lang,430,600):'600 330px "Aangan Sans",sans-serif';g.fillText(lang==='ne'?'बाफ':'vapour',750,lang==='ne'?290:240);});
    word(S,mask,6.4,2.22,.62,{ink:4,tone:.74,spec:.2},{ink:4,tone:.2},move(0,lang==='ne'?1.0:.93,0));
    S.live=(g,t,k)=>{const{dotAt}=k;for(let i=0;i<70;i++){const ph=(t*.13*(1+.4*rnd(i,3))+rnd(i,1))%1,x=mix(-2.7,2.7,rnd(i,2)),q=S.project([x+.16*sin(ph*6+i+t*.5)+ph*.3,1.75+ph*1.5,0]);dotAt(q[0],q[1],8-3*ph,{ink:i%4?'pink':'blue',level:S.dark?3:2+(i%2),alpha:min(1,ph*6)*pow(1-ph,.8)});}
      const o=S.project([lang==='ne'?1.55:.95,1.12,.34]);for(let r=0;r<3;r++){const ph=(t*.5+r/3)%1;g.strokeStyle=k.col('red',S.dark?3:2);g.globalAlpha=(1-ph)*.9;g.lineWidth=3;g.setLineDash([4,7]);g.beginPath();g.arc(o[0],o[1],16+74*ph,0,TAU);g.stroke();}g.setLineDash([]);g.globalAlpha=1;};
  });

  // A microphone on a table, listening.
  P.define('mic',{w:W,h:H,still:5.2,build(S){
    S.cam={eye:[-2.2,2.5,8.6],to:[0,1.62,0],lens:2.3,shift:[0,0]};S.light=[-.6,.9,.7];S.reach=4.4;S.ground=0;S.groundInk=3;S.ao=.5;S.sweep=.5;
    const steel={ink:0,tone:.8,shine:.72,spec:.7,tight:32},gold={ink:3,tone:.8,shine:.5,spec:.7,tight:26,rim:.2},M=[rx(.22),rz(-.32),move(0,2.12,0)];
    S.add(lathe(curve([[0,.2],[.5,.2],[.95,.14],[1.08,.06],[1.08,0]],6),70),steel);S.add(lathe([[.2,.18],[.2,.3],[.1,.36],[.1,1.1]],30),steel);S.add(ball(.19,20),gold,move(0,1.14,0));
    S.add(tube([...Array(29)].map((_,i)=>{const a=mix(PI*.98,TAU+.06,i/28);return[1.02*cos(a),2.12+1.0*sin(a),0];}),.055,12),steel);
    S.add(tube([...Array(57)].map((_,i)=>[0,1.12*sin(i/56*TAU),.74*cos(i/56*TAU)]),.05,10,{closed:true}),gold,...M);
    const mesh=(t,u,v)=>{const a=((u*46+v*20)%1+1)%1,b=((u*46-v*20)%1+1)%1;return a<.26||b<.26?t+.16:.13;};
    S.add(grid(70,44,(u,v)=>{const a=u*TAU,b=(v-.5)*PI;return[.7*cos(b)*cos(a),(sin(b)>0?.46:-.46)*step(0,.05,abs(sin(b)))+.66*sin(b),-.7*cos(b)*sin(a)];},{loopU:true}),{...gold,shine:.15,tex:mesh},...M);
    S.add(lathe([[.72,-.13],[.77,-.1],[.77,.1],[.72,.13]],60),steel,...M);for(const s of[-1,1])S.add(bend(lathe([[.13,0],[.13,.16],[.09,.2],[0,.2]],20),rz(-s*PI/2)),steel,move(s*.95,2.12,0));
    S.live=(g,t,k)=>{const{dotAt}=k,c=S.project([0,2.12,0]);for(const s of[-1,1])for(let i=0;i<19;i++){const x=c[0]+s*(190+i*19),h=(10+92*pow(abs(sin(i*.7-t*2.3*1)*sin(i*.31+t*.9)),.8))*(1-i/21);for(let j=-6;j<=6;j++)if(abs(j)*13<h)dotAt(x,c[1]+j*13,7.5,{ink:i%5===2?'red':'amber',level:S.dark?3:2,alpha:(1-.1*abs(j))*(1-i/24)});}
      sky(g,t,k,[[90,90,'+','amber'],[1110,120,'*','amber'],[1040,520,'·'],[150,520,'+','amber'],[430,60,'·']]);};
  }});

  // The same word on day 1, 3, 7, 16 and 35: each time it is remembered it stands taller.
  both('growing',(S,lang)=>{
    S.cam={eye:[-.7,2.3,10.4],to:[.05,1.55,0],lens:2.2,shift:[0,-4]};S.light=[-.5,1,.8];S.reach=5.4;S.ground=0;S.groundInk=2;S.ao=.45;S.sweep=0;S.ambient=.42;
    const days=[1,3,7,16,35],num=n=>lang==='ne'?String(n).replace(/\d/g,d=>'०१२३४५६७८९'[d]):String(n),green={ink:2,tone:.66,spec:.14,tight:9,rim:.14,edge:.9,tex:veins,fill:.2},stem={ink:2,tone:.6,rim:.1};
    days.forEach((d,i)=>{const x=(i-2)*1.62,z=.1*(i%2),h=[.34,.7,1.15,1.7,2.35][i],mask=P.setType(S,260,200,g=>{g.font=face(lang,150,600);g.fillText(num(d),130,lang==='ne'?116:106);}),ink=[1,4,3,1,4][i],pot=[ry(.02),move(x,0,z)];
      S.add(lathe([[0,.02],[.32,.02],[.42,.56],[.47,.56],[.48,.72],[.43,.72],[.4,.62],[0,.6]],44),{ink:i%2?0:1,tone:.7,spec:.2,tight:10,rim:.15},...pot);
      S.add(grid(24,8,(u,v)=>{const a=mix(-.62,.62,u),y=mix(.5,.1,v),r=mix(.33,.415,(y-.02)/.54)+.006;return[r*sin(a),y,r*cos(a)];}),{ink:0,flat:1,tone:1.4,edge:0,cast:false,hole:(u,v)=>mask(u,v)<.45},...pot);
      const lean=.12*(i%2?1:-1),sp=curve([[0,.55,0],[lean*.4,.6+h*.5,0],[lean,.6+h,.06]],8);S.add(tube(sp,u=>mix(.05,.032,u),8),stem,...pot);
      for(let j=0;j<1+i;j++){const q=sp[floor((j+.6)/(1.6+i)*(sp.length-1))],s=j%2?1:-1;S.add(petal(.36+.09*i-.04*j,.1+.012*i,{cup:.6,curl:.3}),green,rx(-.1),rz(-s*.95),ry(s*.3),move(...q),...pot);}
      const e=sp.at(-1);if(i===0){for(const s of[-1,1])S.add(petal(.3,.11,{cup:.6}),green,rz(-s*.8),move(...e),...pot);}
      else if(i<3){S.add(ball(.1+.05*i,16),{ink,tone:.8,rim:.1},size(.85,1.35,.85),move(e[0],e[1]+.08,e[2]),...pot);}
      else{const n=i===3?9:14,r=i===3?.46:.64;for(let q=0;q<n;q++)S.add(petal(r,.13,{cup:.5,curl:-.05}),{ink,tone:.82,spec:.1,edge:.9,fill:.3,tex:(t,u,v)=>t*mix(.6,1.04,step(0,.9,v))},rx(1.36),ry(q/n*TAU),rx(1.12),move(...e),...pot);S.add(ball(.17+.03*(i-3),18),{ink:3,tone:.95,tex:(t,u,w)=>t*(.7+.5*(rnd(floor(u*20),floor(w*12),3)>.42))},size(1,1,.6),move(e[0],e[1],e[2]+.07),...pot);}
    });
    S.live=(g,t,k)=>{for(let i=0;i<22;i++){const ph=(t*.05+rnd(i,1))%1,q=S.project([mix(1.2,4.2,rnd(i,2))-ph*2.6,2.9-.5*ph+.12*sin(t+i),.3]);k.dotAt(q[0],q[1],6,{ink:i%3?'pink':'amber',level:S.dark?3:3,alpha:sin(PI*ph)*.9});}
      sky(g,t,k,[[90,110,'+','green'],[250,70,'·'],[420,150,'*','green'],[60,330,'·'],[1140,520,'+','green']]);};
  });
})(globalThis);
