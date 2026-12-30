// A flower for every model. The kind of model picks the family (what goes in, what comes out);
// the model's own name grows the plant: petal count, proportions, lean, leaves. Add a model and it has a flower.
(({InkPress:P})=>{
  const {mix,step,rnd,noise,curve,tube,lathe,grid,join,bend,ball,move,rx,ry,rz,size,place,TAU,PI}=P.K,{sin,cos,abs,pow,min,max,sqrt,floor}=Math;
  const {petal,veins}=P.flora;
  const seedOf=s=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
  const INK={blue:0,red:1,green:2,amber:3,pink:4},FAMILY={'text>text':'daisy','text>speech':'bells','speech>text':'spire','image>text':'pansy','image>image':'poppy','text>image':'globe','speech>speech':'bells','image>speech':'spire'};
  const norm=w=>/speech|audio|voice|sound/.test(w)?'speech':/image|photo|video|picture|scan|vision/.test(w)?'image':'text';
  function species({slug,kind='',ink=''}) {
    const h=seedOf(slug),r=i=>rnd(h&65535,i,h>>>16),[a='',b='']=kind.toLowerCase().split(' to '),fams=['daisy','poppy','globe','bells','spire','pansy'];
    return{slug,h,r,family:b?FAMILY[norm(a)+'>'+norm(b)]:fams[h%6],ink:INK[ink]??[1,4,3,0][floor(r(1)*4)]};
  }
  const W=300,H=560,hang=sp=>sp.family==='bells';
  function plant(S,sp,v) {
    const r=i=>sp.r(i+v*40),own=sp.r,{ink,family}=sp,side=v%2?-1:1,lean=side*(hang(sp)?-.3:mix(.12,.5,r(2))),top=mix(4.0,4.35,r(3)),arch=hang(sp);
    S.cam={eye:[0,3.0,14],to:[0,2.62,0],lens:8.9,shift:[0,0]};S.light=[-.5,.8,1.1];S.reach=3.6;S.shadow=620;S.soft=1.2;S.ao=.35;S.sweep=0;S.ambient=.46;S.key=.78;S.grain=.07;
    const G={ink:2,tone:.62,spec:.14,tight:9,rim:.14,edge:.9,tex:veins,fill:.2},stemInk={ink:2,tone:.6,rim:.1,edge:.8};
    const spine=curve([[0,-.1,0],[lean*.05,1.3,0],[lean*.5,2.7,.05],[lean,top,.1],...(arch?[[lean+side*.4,top+.26,.2],[lean+side*.72,top-.08,.3]]:[])],10),on=y=>spine.reduce((b,p)=>abs(p[1]-y)<abs(b[1]-y)?p:b);
    S.add(tube(spine,u=>mix(.065,.038,u),8),stemInk);
    const leaves=2+floor(own(5)*3),wide=mix(.13,.3,own(6)),long=mix(1.0,1.6,own(7));
    for(let i=0;i<leaves;i++){const y=.35+i*(family==='spire'?.42:.66)+.2*r(8+i),p=on(y),s=(i%2?1:-1)*side;S.add(petal(long*(1-.13*i),wide,{cup:.7,curl:.34,nv:18}),G,rx(-.15),rz(-s*mix(.62,1.05,r(12+i))),ry(s*.35),move(p[0],p[1],p[2]));}
    const head=[lean,top,.1],face=mix(.95,1.2,r(20)),roll=side*mix(-.1,.35,r(21)),up=[rx(face),rz(-roll),move(...head)];
    const skin=(t,u,v)=>{const q=abs((((u-.5)*(1.7-v*.6)*7)%1+1)%1-.5);return t*mix(.5,1.02,step(0,.95,v))*(.8+.24*step(.03,.3,q))+.05*step(.82,1,v);},
      M=(o={})=>({ink,tone:ink===3?1.12:.74,spec:.1,tight:7,rim:.1,tex:skin,edge:.95,line:.08,fill:.3,...o}),seed={ink:3,tone:.95,edge:.5,tex:(t,u,w)=>t*(.7+.5*(rnd(floor(u*26),floor(w*16),3)>.42))};
    const ring=(n,a,L,Wd,y,mat,o={},off=0)=>{const p=petal(L,Wd,o);for(let i=0;i<n;i++){const j=r(100+i)-.5;S.add(p,mat,rx(a+j*.14),ry((i+off)/n*TAU+j*.07),move(0,y,0),...up);}};
    if(family==='daisy') {
      const n=9+floor(own(30)*8),L=mix(.98,1.22,own(31)),Wd=min(.3,mix(2.4,3.1,own(32))/n);
      ring(n,1.42,L,Wd,0,M(),{cup:.5,curl:-.1});ring(n,1.22,L*.84,Wd*.92,.05,M({tone:.88}),{cup:.6,curl:-.05},.5);
      S.add(ball(.36,22),seed,size(1,.62,1),move(0,.08,0),...up);
    } else if(family==='poppy') {
      const n=4+floor(own(30)*3);ring(n,1.12,1.2,.72,0,M(),{cup:.55,curl:.1});ring(n,.82,1.0,.6,.06,M({tone:.86}),{cup:.7,curl:.08},.5);
      S.add(lathe([[0,.34],[.2,.34],[.24,.26],[.12,.02]],18),{ink:2,tone:.8,tex:(t,u)=>t*(.75+.4*(((u*10)%1)>.5))},...up);
      for(let i=0;i<30;i++){const a=i*2.4,q=.34+.16*rnd(i,1);S.add(ball(.035,6),{ink:3,tone:1,edge:0},move(q*cos(a),.3+.12*rnd(i,2),q*sin(a)),...up);}
    } else if(family==='pansy') {
      const blot=(u,v)=>v<.34+.12*sin(u*21)?0:ink,mk=(L,Wd)=>petal(L,Wd,{cup:.22,curl:-.08,base:.5}),flat=[rx(1.36),rz(-roll*.6),move(...head)],back=M({tone:.62}),front=M({ink:blot,tone:.92,tex:(t,u,v)=>{const e=.34+.12*sin(u*21);return v<e?t*.26:skin(t,u,v);}});
      for(const[s,a]of[[1,.42],[-1,-.42]])S.add(mk(1.22,.62),back,rx(1.5),ry(PI+a),move(0,-.06,0),...flat);
      for(const a of[1.32,-1.32])S.add(mk(1.12,.6),front,rx(1.45),ry(a),move(0,.0,0),...flat);S.add(mk(1.2,.74),front,rx(1.42),ry(0),move(0,.07,0),...flat);
      S.add(ball(.15,12),{ink:3,tone:1.05},size(1,.7,1),move(0,.2,0),...flat);
    } else if(family==='globe') {
      const p=petal(.52,.13,{cup:.6,curl:.1,nu:5,nv:7}),N=110,R=.5,mat=M({edge:.7});for(let i=0;i<N;i++){const y=1-2*(i+.5)/N,q=Math.acos(y),a=i*2.39996;S.add(p,i%3?mat:M({tone:1.0,edge:.7}),move(0,R,0),rx(q),ry(a),move(head[0],head[1]+.1,head[2]));}
      S.add(ball(.62,16),{ink,tone:.5},move(head[0],head[1]+.1,head[2]));
    } else if(family==='spire') {
      const n=30+floor(own(30)*8),five=join([0,1,2,3,4].map(i=>bend(petal(.36,.13,{cup:.5,curl:-.1,nu:6,nv:8}),place(rx(1.05),ry(i*TAU/5))))),mat=[M(),M({tone:1.0})];
      for(let i=0;i<n;i++){const u=i/n,y=mix(2.0,top+.35,u),p=y<top?on(y):[lean,y,.1],q=mix(1.12,.4,pow(u,1.2)),a=i*2.4,o=.34*q;S.add(five,mat[i%2],size(q),rx(mix(1.25,.5,u)),ry(a),move(p[0]+o*.8*sin(a),y,p[2]+o*.8*cos(a)));if(i%2===0)S.add(ball(.05*q,6),{ink:3,tone:1,edge:.2},move(p[0]+o*1.1*sin(a),y+.05,p[2]+o*1.1*cos(a)));}
      S.add(tube([[lean,top,.1],[lean+.02,top+.4,.1]],.04,6),stemInk);
    } else {
      const n=4+floor(own(30)*3),flare=mix(.4,.54,own(31)),lobes=5+floor(own(32)*2);
      const cup=grid(40,18,(u,v)=>{const a=u*TAU,w=v<.12?mix(.03,.2,v/.12):mix(.2,.3,step(.1,.6,v))+(flare-.3)*pow(max(0,(v-.6)/.4),2)*(1+.28*cos(a*lobes)),y=-.86*v-.07*pow(v,6)*cos(a*lobes);return[w*cos(a),y,-w*sin(a)];},{loopU:true}),mat=M({tex:(t,u,v)=>t*(.78+.3*step(.0,.5,abs(((u*lobes)%1)-.5)*2))*(1.12-.35*v)+(v>.93?.14:0)});
      for(let i=0;i<n;i++){const u=1-i/n,k=min(spine.length-1,floor(mix(.5,1,u)*(spine.length-1))),p=spine[k],s=i%2?-1:1,q=mix(1.08,.76,u),x=p[0]+s*(i?.36:.02),y=p[1]-(i?.16:.1),z=p[2]+.2;S.add(tube(curve([[p[0],p[1],p[2]],[(p[0]+x)/2,p[1]+.06,z],[x,y,z]],5),.026,6),stemInk);S.add(cup,mat,size(q),rx(-.32),rz(s*(i?.24:.05)),move(x,y,z));S.add(ball(.05,6),{ink:3,tone:1.05,edge:.2},move(x+s*.18,y-.93*q,z+.28));}
    }
  }
  // Register a plant as an ordinary plate: bloom:<slug>, or bloom:<slug>:<n> for another stem of the same kind.
  function sow(model,stems=2){const sp=species(model);for(let v=0;v<stems;v++)P.define('bloom:'+model.slug+(v?':'+v:''),{w:W,h:H,build:S=>plant(S,sp,v)});return sp;}
  P.bloom={sow,species,w:W,h:H};
  // The page lists its models once, as data; each gets three stems.
  const list=typeof document==='undefined'?null:document.getElementById('bloom-models');
  if(list)P.bloom.models=JSON.parse(list.textContent).map(m=>({...m,...sow(m,3)}));
})(globalThis);
