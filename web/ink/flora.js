// Shared by the landing plates: lotus, lily pads, and moving water.
(({InkPress:P})=>{
  const {clamp,mix,step,rnd,noise,fbm,curve,tube,lathe,grid,join,bend,ball,move,rx,ry,rz,size,place,TAU,PI}=P.K,{sin,cos,abs,pow,hypot,sqrt,min,max}=Math;
  // One petal, rooted at the origin, growing along +y and cupped towards +z.
  const petal=(L,W,{cup=.5,curl=.25,tip=1.5,base=.28,nu=14,nv=22}={})=>grid(nu,nv,(u,v)=>{
    const s=(u-.5)*2,w=W*(pow(sin(PI*pow(mix(.05,.985,v),1.12)),.62)*.98+.05*(1-v))+W*base*pow(1-v,3)*.4,a=s*w;
    return[a,L*v,cup*W*(s*s)*sin(PI*min(1,v*1.05))*1.1+curl*L*(pow(v,2.2)-.2*v)];});
  const veins=(t,u,v)=>{const q=abs((((u-.5)*(1.6-v*.5)*9)%1+1)%1-.5);return .16*(1-v)+t*(.84+.2*step(.05,.35,q))*(1-.12*step(.9,1,v))-(abs(u-.5)<.02?.05:0);};
  // Rings of petals from the outside in: [count, tilt from upright, length, width, lift].
  const rings={open:[[9,1.36,1.18,.36,0],[9,1.08,1.2,.36,.04],[8,.78,1.16,.35,.08],[7,.48,1.04,.32,.12],[6,.24,.86,.27,.15]],half:[[8,.92,1.18,.38,0],[8,.62,1.2,.38,.04],[7,.36,1.14,.36,.06],[5,.16,1.02,.32,.08]],bud:[[6,.34,1.12,.4,0],[5,.17,1.14,.4,.02],[4,.06,1.06,.36,.03]]};
  const thread={ink:3,tone:.95,edge:.3};
  function lotus(S,kind,ops,{mirror=false,ink=4,spin=0,tone=1}={}) {
    const flip=mirror?[size(1,-1,1)]:[],hole=mirror?ripple:null;
    rings[kind].forEach(([n,a,L,W,y],r)=>{const p=petal(L,W,{cup:.8,curl:-.12+.12*r}),mat={ink:(u,v)=>v+.12*abs(u-.5)>.9||r===0&&v<.25?1:ink,tone:(1.3-.04*r)*tone,spec:.12,tight:8,rim:.1,tex:veins,edge:.9,line:.1,hole,cast:!mirror,fill:.3};
      for(let i=0;i<n;i++){const j=rnd(i,r,3)-.5;S.add(p,mat,rx(a+j*.12),ry((i+.5*(r%2))/n*TAU+spin+j*.12),move(0,y,0),...flip,...ops);}});
    if(kind==='open'&&!mirror){S.add(lathe([[.0,.36],[.2,.36],[.24,.32],[.13,.05]],24),{ink:3,tone:.85,tex:(t,u,v)=>t*(.8+.3*(((u*12)%1)>.5))},...ops);for(let i=0;i<34;i++){const a=i*2.4,q=.24+.1*rnd(i,1);S.add(tube([[.18*cos(a),.1,.18*sin(a)],[q*1.15*cos(a),.38+.1*rnd(i,2),q*1.15*sin(a)]],.02,5),thread,...ops);}}
  }
  // Water breaks a reflection into long lying strokes.
  const ripple=(u,v,X,Y,Z)=>noise(X*1.1+9,Y*13+Z*3.1,41)+.3*noise(X*5,Y*30,12)>.08+.12*abs(Y);
  const pad=(R,seed=0)=>grid(72,14,(u,v)=>{const g=.075,a=mix(g,1-g*.4,u)*TAU,k=1+.03*sin(a*5+seed)+.02*sin(a*11),r=R*v*k;return[r*cos(a),.035+.07*R*pow(v,5)*(.7+.5*sin(a*4+seed))-.03*(1-v),-r*sin(a)];});
  const padSkin=(t,u,v)=>{const q=abs(((u*19)%1)-.5);return t*(.82+.3*step(.02,.2,q)*(1-v*.25)+(q<.03&&v>.08?.28:0))+.05*noise(u*60,v*14,2);};
  function lily(S,R,ops,{seed=0,ink=0,tone=.62}={}){S.add(pad(R,seed),{ink,tone,spec:.18,tight:9,tex:padSkin,edge:1,rim:.12},ry(seed*1.7),...ops);}
  P.flora={petal,lotus,lily,pad,ripple,veins};
})(globalThis);
