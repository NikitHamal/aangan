// The five tools, each as a thing from a school desk: a glass over a page, a radio, two tins on a string, two sheets that answer each other, a fat dictionary.
(({InkPress:P})=>{
  const {clamp,mix,step,rnd,noise,curve,tube,lathe,grid,join,bend,ball,slab,box,rod,move,rx,ry,rz,size,place,TAU,PI}=P.K,{sin,cos,abs,floor,hypot,pow,min,max}=Math,{sky}=P.parts;
  const W=960,H=760,face=(lang,n,w=500)=>(lang==='ne'?P.NEPALI:'500 SIZEpx "Aangan Sans",sans-serif').replace('500',w).replace('SIZE',n);
  const round=(w,h,r,n=7)=>[[1,1],[-1,1],[-1,-1],[1,-1]].flatMap(([a,b],q)=>[...Array(n+1)].map((_,i)=>{const t=(q+i/n)*PI/2;return[a*(w/2-r)+r*cos(t),b*(h/2-r)+r*sin(t)];}));
  const base=(S,to=[0,1.5,0])=>{S.cam={eye:[-2.4,3.6,10],to,lens:2.75,shift:[0,0]};S.light=[-.6,1,.7];S.reach=4.4;S.ground=0;S.groundInk=0;S.ao=.55;S.sweep=.35;};
  const both=(name,build)=>{for(const lang of['en','ne'])P.define(name+':'+lang,{w:W,h:H,faces:[500],still:5.2,build:S=>build(S,lang)});};

  // A glass leaning over a page. The line under it comes up large.
  both('t-eye',(S,lang)=>{
    base(S,[.1,1.45,0]);
    const L=lang==='ne'?'पानीको चक्र':'The water cycle',big=lang==='ne'?'पानी':'water';
    const page=P.setType(S,760,900,g=>{g.textAlign='left';g.font=face(lang,92);g.fillText(L,60,100);for(let i=0;i<11;i++)g.fillRect(60,200+i*58,[640,600,650,560,380,630,640,590,650,610,340][i],16);});
    const P0=[rx(-.5),ry(.12),move(-.25,1.42,-.35)];
    S.add(box(3.5,.09,.0+3.9,.02),{ink:1,tone:.6,spec:.2},move(-.1,.045,.1));
    S.add(slab(round(3.35,3.9,.12),.16,.03),{ink:1,tone:.62,spec:.25,rim:.1},...P0);
    S.add(grid(30,30,(u,v)=>[(u-.5)*3.14,(.5-v)*3.7,.1+.06*sin(PI*u)]),{ink:0,tone:1.1,edge:.7,glint:0,tex:(t,u,v)=>page(u,v)>.42?.1:t},...P0);
    const G=[rz(-.62),rx(-.28),ry(-.16),move(.55,1.95,1.25)],lens=P.setType(S,620,620,g=>{g.font=face(lang,lang==='ne'?225:172,600);g.fillText(big,310,lang==='ne'?330:318);g.fillRect(40,470,540,34);g.fillRect(80,90,460,34);}),ca=cos(.5),sa=sin(.5);
    S.add(grid(60,14,(u,v)=>{const a=u*TAU,r=1.02*v;return[r*cos(a),r*sin(a),.06*(1-v*v)];},{loopU:true}),{ink:4,tone:1.12,spec:.5,tight:30,edge:.4,cast:false,tex:(t,u,v)=>{const a=u*TAU-.62,x=.5+.5*v*cos(a),y=.5-.5*v*sin(a);return lens(x,y)>.42?.08:min(1.1,t+.12);}},...G);
    S.add(tube([...Array(61)].map((_,i)=>[1.08*cos(i/60*TAU),1.08*sin(i/60*TAU),0]),.105,14,{closed:true}),{ink:3,tone:.85,shine:.45,spec:.7,tight:26,rim:.2},...G);
    S.add(bend(lathe([[0,-2.5],[.13,-2.46],[.17,-2.3],[.145,-1.7],[.1,-1.42],[.13,-1.36],[.13,-1.18],[0,-1.12]],26),rx(0)),{ink:1,tone:.6,spec:.6,tight:20,rim:.2},...G);
    S.live=(g,t,k)=>{const c=S.project([.55,1.95,1.3]);for(let i=0;i<20;i++){const a=i/20*TAU+t*.12,r=236+8*sin(t*1.4+i);k.dotAt(c[0]+r*cos(a),c[1]+r*sin(a),6,{ink:i%3?'red':'amber',level:S.dark?3:2,alpha:.35+.6*pow(max(0,sin(t*1.1-i*.7)),2)});}
      sky(g,t,k,[[90,120,'+','red'],[850,90,'*','amber'],[890,560,'+'],[60,560,'·']]);};
  });

  // The radio on the window sill.
  P.define('t-voice',{w:W,h:H,still:5.2,build(S){
    base(S,[.15,1.5,0]);S.groundInk=4;
    const body={ink:4,tone:.72,spec:.35,tight:18,rim:.16},cream={ink:3,tone:1.15,spec:.2,edge:.9},steel={ink:0,tone:.85,shine:.65,spec:.7,tight:30},R=[ry(.16),move(0,1.2,0)];
    S.add(slab(round(4.3,2.3,.42),1.15,.1),body,...R);
    S.add(slab(round(3.94,1.94,.3),.08,.02),cream,move(0,0,.58),...R);
    const hole=(u,v)=>{const x=u*2-1,y=v*2-1;if(x*x+y*y>.96)return false;const a=((u*17)%1)-.5,b=((v*17)%1)-.5;return a*a+b*b<.1;};
    S.add(lathe([[.9,0],[.9,.1],[.82,.13],[.8,.06]],60),steel,rx(PI/2),move(-.98,0,.6),...R);
    S.add(grid(50,12,(u,v)=>{const a=u*TAU,r=.8*v;return[r*cos(a),r*sin(a),.06-.05*v];},{loopU:true}),{ink:0,tone:.55,edge:.3,tex:(t,u,v)=>{const x=v*cos(u*TAU)*7,y=v*sin(u*TAU)*7,a=x-floor(x)-.5,b=y-floor(y)-.5;return a*a+b*b<.085?.02:t+.2;}},move(-.98,0,.62),...R);
    S.add(slab(round(1.72,.52,.08),.05,.01),{ink:0,tone:.3,spec:.6,tight:30},move(.98,.5,.63),...R);
    for(let i=0;i<13;i++)S.add(box(.028,i%3?.13:.24,.02),{ink:3,tone:1.5,flat:1,edge:0},move(.27+i*.118,.5,.67),...R);
    S.add(box(.05,.44,.03),{ink:1,tone:.95,flat:1,edge:.4},move(1.2,.5,.69),...R);
    for(const[x,r]of[[.5,.27],[1.44,.27]]){S.add(lathe([[r,0],[r,.2],[r*.86,.27],[0,.27]],40,{flute:(a,p)=>1+.03*cos(a*18)}),{ink:1,tone:.66,spec:.4,tight:16,rim:.2},rx(PI/2),move(x,-.32,.6),...R);S.add(box(.04,.18,.02),{ink:0,tone:1.5,flat:1,edge:0},move(x,-.2,.885),...R);}
    S.add(tube(curve([[-1.6,1.06,0],[-1.6,1.42,0],[-1.2,1.62,0],[1.2,1.62,0],[1.6,1.42,0],[1.6,1.06,0]],8),.075,12),{ink:1,tone:.6,spec:.5,rim:.2},...R);
    S.add(rod([1.75,1.1,-.3],[2.35,2.45,-.4],.03,8),steel,...R);S.add(ball(.075,12),steel,move(2.35,2.45,-.4),...R);
    S.live=(g,t,k)=>{const c=S.project([2.42,3.62,-.5]),D=S.dark;for(let r=0;r<4;r++){const ph=(t*.32+r/4)%1,q=26+150*ph;for(const s of[-1,1])for(let i=-5;i<=5;i++){const a=i*.115+(s<0?PI:0);k.dotAt(c[0]+q*cos(a),c[1]+q*sin(a),7,{ink:r%2?'red':'pink',level:D?3:2,alpha:sin(PI*ph)*(1-abs(i)*.1)});}}
      const o=S.project([-.98,1.2,.7]);for(let i=0;i<26;i++){const ph=(t*.3+rnd(i,1))%1,a=rnd(i,2)*TAU,q=96+ph*110;k.dotAt(o[0]+q*cos(a),o[1]+q*sin(a),6,{ink:i%3?'pink':'amber',level:D?3:2,alpha:sin(PI*ph)*.8});}
      sky(g,t,k,[[70,110,'+','red'],[180,60,'·'],[60,420,'*','amber'],[900,600,'+']]);};
  }});

  // Two tins and a string.
  P.define('t-ear',{w:W,h:H,still:5.2,build(S){
    base(S,[0,1.62,0]);S.groundInk=3;
    const tin={ink:3,tone:.82,shine:.42,spec:.7,tight:22,rim:.2,tex:(t,u,v,X,Y,Z)=>t},band={ink:1,tone:.72,spec:.2},steel={ink:0,tone:.9,shine:.7,spec:.7,tight:30};
    const can=(...ops)=>{S.add(lathe([[.74,0],[.78,.02],[.78,.1],[.74,.14],[.74,.34],[.77,.38],[.74,.42]],60),steel,...ops);S.add(lathe([[.745,.42],[.745,1.5]],60),{...band,tex:(t,u,v)=>{const w=((u*10)%1),z=abs(w-.5)*2;return v>.2+.3*z&&v<.34+.3*z||v>.62+.2*z&&v<.68+.2*z?1.15:t;}},...ops);S.add(lathe([[.74,1.5],[.77,1.54],[.74,1.58],[.74,1.86],[.78,1.9],[.78,1.98],[.72,1.98],[.7,1.9],[.7,.2]],60),steel,...ops);S.add(grid(40,2,(u,v)=>[.74*v*cos(u*TAU),.06,-.74*v*sin(u*TAU)],{loopU:true}),{ink:0,tone:.8,spec:.4},...ops);};
    const A=[rz(1.12),ry(.42),move(-1.15,1.02,.75)],B=[rz(-1.42),ry(.2),move(.75,1.92,-.5)];
    can(...A);can(...B);const book=(ink,w,h,d,...ops)=>{for(const s of[-1,1])S.add(box(w,.09,d,.02),{ink,tone:.64,spec:.25},move(0,s*(h/2-.045),0),...ops);S.add(box(w-.12,h-.16,d-.12),{ink:0,tone:1.05,tex:(t,u,v)=>t*(.78+.28*(((v*5)%1)>.4))},...ops);S.add(box(.09,h,d,.02),{ink,tone:.6},move(w/2-.045,0,0),...ops);};
    book(2,2.3,.6,1.7,ry(.2),move(1.75,.3,-.55));book(4,2.1,.52,1.55,ry(-.1),move(1.8,.86,-.55));
    const p=K=>{const m=place(...K);return[m[3],m[7]+.0,m[11]];},a=p(A),b=p(B),line=t=>{const n=60;return[...Array(n+1)].map((_,i)=>{const u=i/n;return[mix(a[0],b[0],u),mix(a[1],b[1],u)-.3*sin(PI*u),mix(a[2],b[2],u)+.95*sin(PI*u)];});};
    S.add(tube(line(0),.022,6),{ink:0,tone:.3,edge:.4});
    const rope=line(0);
    S.live=(g,t,k)=>{const D=S.dark;for(let w=0;w<3;w++)for(let i=0;i<16;i++){const u=((t*.22+w/3)%1)+i*.011;if(u>1)continue;const q=S.project(rope[floor(u*60)]),h=16*sin(i/15*PI)*sin(i*1.3+t*9);k.dotAt(q[0],q[1]+h,8,{ink:w%2?'red':'amber',level:D?3:2,alpha:sin(PI*clamp(u))});}
      const m=place(...B),o=S.project([m[1]*2.2+m[3],m[5]*2.2+m[7],m[9]*2.2+m[11]]);for(let r=0;r<3;r++){const ph=(t*.4+r/3)%1;for(let i=-4;i<=4;i++){const an=-.12+i*.17,q=30+100*ph;k.dotAt(o[0]+q*cos(an),o[1]+q*sin(an),7,{ink:'amber',level:D?3:2,alpha:sin(PI*ph)});}}
      sky(g,t,k,[[90,140,'+','amber'],[250,70,'·'],[420,120,'*','red'],[60,600,'·'],[890,640,'+','amber']]);};
  }});

  // Two sheets saying the same thing to each other.
  P.define('t-turn',{w:W,h:H,still:5.2,build(S){
    base(S,[0,1.75,0]);S.groundInk=2;
    const bubble=(w,h,r,s)=>{const o=round(w,h,r),i=o.findIndex(p=>p[1]===Math.min(...o.map(q=>q[1])));const pts=o.slice();const at=pts.findIndex((p,n)=>p[1]<-h/2+1e-6&&pts[(n+1)%pts.length][1]<-h/2+1e-6);pts.splice(at+1,0,[s*.62-.34,-h/2],[s*1.0,-h/2-.62],[s*.62+.34,-h/2]);return pts;};
    const put=(ink,s,tones,...ops)=>{S.add(slab(bubble(2.7,1.75,.36,s),.42,.07),{ink,tone:.72,spec:.4,tight:18,rim:.16},...ops);[.42,.06,-.3].forEach((y,i)=>S.add(slab(round([2.0,1.7,1.15][i],.17,.08,4),.08,.015),{ink:0,tone:1.35,edge:.9},move([0,-.15,-.42][i],y,.24),...ops));};
    put(2,-1,0,ry(.3),rz(.05),move(-1.05,2.55,-.35));put(3,1,0,ry(-.12),rz(-.04),move(1.05,1.5,.65));
    S.add(box(4.6,.16,2.2,.04),{ink:2,tone:.55,spec:.2},ry(.1),move(0,.08,.1));S.add(box(4.35,.16,2.0,.04),{ink:0,tone:1.05,tex:(t,u,v)=>t*(.8+.25*(((v*5)%1)>.4))},ry(.02),move(.05,.24,.1));
    S.live=(g,t,k)=>{const D=S.dark,a=S.project([.75,3.05,0]),b=S.project([2.35,2.75,.5]),c=S.project([-.7,1.15,.8]),d=S.project([-2.2,1.25,.2]);
      for(const[p,q,s,ink]of[[a,b,-1,'green'],[c,d,1,'amber']])for(let i=0;i<13;i++){const u=(i/13+t*.12)%1,x=mix(p[0],q[0],u),y=mix(p[1],q[1],u)+s*80*sin(PI*u);k.dotAt(x,y,8-2*u,{ink,level:D?3:2,alpha:sin(PI*u)});}
      sky(g,t,k,[[90,300,'+','green'],[150,90,'·'],[820,100,'*','amber'],[900,420,'·'],[880,640,'+','green']]);};
  }});

  // The dictionary that is never quite shut.
  P.define('t-dict',{w:W,h:H,still:5.2,build(S){
    base(S,[.05,1.6,0]);S.reach=4.2;
    const cover={ink:0,tone:.62,spec:.4,tight:16,rim:.16},gold={ink:3,tone:.95,shine:.35,spec:.6,edge:.5},R=[ry(-.62),move(.1,0,0)],w=2.35,h=3.0,d=1.35;
    for(const s of[-1,1])S.add(box(w,h,.12,.03),cover,move(0,h/2,s*d/2),...R);
    S.add(grid(24,2,(u,v)=>{const a=mix(-PI/2,PI/2,u);return[-w/2-.26*cos(a),v*h,(d/2+.06)*sin(a)];}),cover,...R);
    for(const y of[.4,.62,2.3,2.52])S.add(grid(24,1,(u,v)=>{const a=mix(-PI/2,PI/2,u);return[-w/2-.29*cos(a),y+v*.07,(d/2+.08)*sin(a)];}),gold,...R);
    const leaves=(t,u,v)=>t*(.74+.34*(((v*26)%1)>.35));
    S.add(grid(2,30,(u,v)=>[mix(-w/2,w/2-.12,u),h-.13,mix(-d/2+.05,d/2-.05,v)]),{ink:0,tone:1.05,edge:.5,tex:leaves},...R);
    S.add(grid(30,24,(u,v)=>[w/2-.12-.05*sin(PI*v),.1+u*(h-.23),mix(-d/2+.05,d/2-.05,v)]),{ink:0,tone:1.05,edge:.5,tex:leaves},...R);
    [1,2,3,4,1].forEach((ink,i)=>S.add(slab(round(.42,.36,.1,4),.05,.01),{ink,tone:.85,edge:.9},ry(0),move(w/2+.06,2.55-i*.5,d/2-.2-i*.23),...R));
    const emb=slab([...Array(16)].map((_,i)=>{const r=i%2?.26:.5,a=i/16*TAU;return[r*cos(a),r*sin(a)];}),.05,.01);S.add(emb,gold,move(.05,1.75,d/2+.08),...R);S.add(ball(.2,16),{ink:1,tone:.75,spec:.3},size(1,1,.3),move(.05,1.75,d/2+.12),...R);
    S.add(slab(round(1.3,.12,.05,3),.03,.008),gold,move(.05,.72,d/2+.075),...R);
    S.add(grid(4,24,(u,v)=>[w/2-.35+(u-.5)*.2+.05*sin(v*6),mix(.1,.02,min(1,v*4)),d/2-.3+v*1.5]),{ink:1,tone:.85,edge:.9},...R);
    for(const y of[.045,.37])S.add(box(2.3,.09,1.6,.02),{ink:1,tone:.64,spec:.25},ry(.24),move(-1.75,y,1.1));S.add(box(2.2,.26,1.5),{ink:0,tone:1.05,tex:(t,u,v)=>t*(.78+.28*(((v*5)%1)>.4))},ry(.24),move(-1.75,.2,1.1));
    S.live=(g,t,k)=>{const D=S.dark;for(let i=0;i<34;i++){const ph=(t*.09*(1+.4*rnd(i,3))+rnd(i,1))%1,q=S.project([mix(-1.0,1.3,rnd(i,2))+.2*sin(ph*5+i),2.95+ph*1.35,mix(-.4,.4,rnd(i,4))]);k.dotAt(q[0],q[1],8-3*ph,{ink:['blue','red','amber','green'][i%4],level:D?3:2,alpha:min(1,ph*6)*pow(1-ph,.7)});}
      sky(g,t,k,[[110,120,'+'],[70,330,'·','red'],[850,150,'*','amber'],[900,520,'+']]);};
  }});
})(globalThis);
