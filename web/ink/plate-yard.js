// The end of the page: an aangan, the yard of a house, with a book open in the middle of it. By day in the light theme, by lamp in the dark one.
(({InkPress:P})=>{
  const {clamp,mix,step,rnd,noise,curve,tube,lathe,grid,join,bend,ball,slab,box,rod,move,rx,ry,rz,size,place,TAU,PI}=P.K,{sin,cos,abs,floor,hypot,pow,min,max}=Math,{person}=P.parts,{petal}=P.flora;
  const LAMP=[.62,.62,1.02],HX=-1.35,HZ=-1.75;
  function build(S,{tall}) {
    const D=S.dark;
    S.cam=tall?{eye:[3.2,7.6,14.5],to:[-.05,1.25,-.25],lens:2.86,shift:[0,30]}:{eye:[3.2,6.2,14.5],to:[.05,1.25,-.25],lens:2.05,shift:[0,14]};
    S.light=D?[.55,1,.5]:[-.75,1,.75];S.reach=6.8;S.shadow=1300;S.soft=1.4;S.ao=.5;S.sweep=0;S.grain=.07;S.ground=-.42;S.groundInk=0;
    S.ambient=D?.2:.4;S.key=D?.2:.82;
    // The lamp: whatever is near it is lit and turns to amber.
    const near=(X,Y,Z)=>{const d=hypot(X-LAMP[0],(Y-LAMP[1])*.9,Z-LAMP[2]);return 1/(1+d*d*.42);};
    const kept=new Map(),M=m=>{if(!D)return m;if(kept.has(m))return kept.get(m);const o=lamp(m);kept.set(m,o);return o;},lamp=m=>{const ink=m.ink,tex=m.tex,k=m.own?0:1;return{...m,flat:m.flat,tex:(t,u,v,X,Y,Z,q,s,r)=>{let a=tex?tex(t,u,v,X,Y,Z,q,s,r):t;return a+k*(m.tone??.7)*1.05*near(X,Y,Z)*(a/(t+.05)>.6?1:.4);},ink:k?(u,v,X,Y,Z,x,y)=>{const i=typeof ink==='function'?ink(u,v,X,Y,Z,x,y):ink||0;return i===0&&near(X,Y,Z)+.1*(rnd(floor(X*60),floor(Z*60),floor(Y*60))-.5)>.42?3:i;}:ink};};
    const add=(m,mat,...o)=>S.add(m,M(mat),...o);
    // The ground of the yard, swept and smeared smooth, with grass around it.
    const R=(a,w,d,e=5)=>{const c=cos(a),s=sin(a);return[w*Math.sign(c)*pow(abs(c),2/e),d*Math.sign(s)*pow(abs(s),2/e)];};
    const yard=(x,z)=>pow(abs(x-.25)/3.35,5)+pow(abs(z-.35)/1.95,5);
    add(grid(110,26,(u,v)=>{const[x,z]=R(u*TAU,5.35*v,3.05*v);return[x,.018*noise(x*2,z*2,4),-z];},{loopU:true}),{ink:(u,v,X,Y,Z)=>yard(X,Z)+.12*noise(X*2.2,Z*2.2,5)<1?3:2,tone:.84,edge:.7,tex:(t,u,v,X,Y,Z)=>{const y=yard(X,Z)+.12*noise(X*2.2,Z*2.2,5);return y<1?t*(1.16+.05*sin(hypot(X-.3,(Z-.7)*1.3)*17+1.5*noise(X,Z,3))):t*(.78+.42*noise(X*11,Z*17,8))-(y<1.12?.1:0);}});
    add(grid(130,5,(u,v)=>{const[x,z]=R(u*TAU,5.35,3.05);return[x*(1-.02*v),-.4*v,-z*(1-.02*v)];},{loopU:true}),{ink:(u,v)=>v<.24+.1*noise(u*90,1,3)?2:3,tone:.6,edge:.7,tex:(t,u,v)=>t*(.75+.3*noise(u*120,v*5,6))});
    // The house: red clay below, white above, a wooden balcony, a roof of straw.
    const H=[move(HX,0,HZ)],wood={ink:3,tone:.42,edge:.9},pane=(lit)=>D&&lit?{ink:3,tone:1.25,flat:1,edge:.8,own:1,tex:()=>1.02}:{ink:0,tone:.22,edge:.8};
    add(box(4.5,.2,1.9,.03),{ink:3,tone:.72},move(0,.1,.12),...H);
    add(box(3.9,1.02,1.35,.02),{ink:1,tone:.68,edge:.9,tex:(t,u,v)=>t*(.9+.1*noise(u*9,v*7,2))},move(0,.7,0),...H);
    add(box(3.9,.98,1.35,.02),{ink:0,tone:1.2,edge:.9,fill:.5,tex:(t,u,v)=>(D?t*.9:t*.62+.5)*(.97+.05*noise(u*9,v*7,3))},move(0,1.7,0),...H);
    add(box(4.15,.07,.5,.01),wood,move(0,1.2,.86),...H);for(const x of[-1.98,-1,0,1,1.98])add(rod([x,.2,1.06],[x,2.28,1.06],.045,7),wood,...H);
    add(rod([-1.98,1.58,1.06],[1.98,1.58,1.06],.03,6),wood,...H);const rail={...wood,tone:.5};for(let i=0;i<34;i++){const x=mix(-1.93,1.93,i/33);add(rod([x,1.23,1.06],[x,1.57,1.06],.013,4),rail,...H);}
    add(box(.62,.86,.03),wood,move(-.15,.63,.69),...H);add(box(.46,.74,.03),pane(1),move(-.15,.6,.705),...H);
    for(const x of[-1.35,1.12]){add(box(.62,.5,.03),wood,move(x,.76,.69),...H);add(box(.46,.36,.03),pane(x<0),move(x,.76,.705),...H);add(rod([x,.58,.73],[x,.94,.73],.02,4),wood,...H);add(rod([x-.23,.76,.73],[x+.23,.76,.73],.02,4),wood,...H);}
    for(const[x,l]of[[-1.42,0],[-.1,1],[1.28,1]]){add(box(.56,.6,.03),{ink:2,tone:.6,edge:.9},move(x,1.72,.69),...H);add(box(.4,.46,.03),pane(l),move(x,1.72,.705),...H);add(rod([x,1.5,.73],[x,1.95,.73],.02,4),{ink:2,tone:.6},...H);}
    const straw=(t,u,v,X,Y,Z)=>t*(.82+.34*noise(X*26,Y*3+Z*2,7))-.08*step(.1,0,abs(((v*4)%1)-.5)-.38);
    for(const s of[-1,1])add(grid(60,14,(u,v)=>{const x=mix(-2.42,2.42,u),q=v*1.28;return[x+.1*(x>0?1:-1)*v,3.12-.92*v-.12*v*v+.02*noise(x*9,v*6,2),s*q];}),{ink:3,tone:.86,edge:.7,tex:straw,fill:.2},...H);
    for(const s of[-1,1])add(grid(1,10,(u,v)=>{const y=mix(2.18,3.05,v),w=1.0*(1-v);return[s*1.96,y,(u*2-1)*w*s];}),{ink:0,tone:1.0,edge:.6,tex:t=>D?t:t+.3},...H);
    add(tube([[-2.42,3.12,0],[0,3.15,0],[2.42,3.12,0]],.1,10),{ink:3,tone:.7,tex:straw},...H);
    // Clay pots by the door, corn drying under the balcony.
    const clay={ink:1,tone:.62,spec:.25,rim:.15},corn={ink:3,tone:1.05,tex:(t,u,v)=>t*(.8+.3*(((v*9)%1)>.4))};
    const pot=(x,z,k)=>add(lathe(curve([[0,.02],[.16,.02],[.27,.2],[.2,.38],[.13,.43],[.17,.48],[.15,.5]],5),26),clay,size(k),move(x,.0,z));pot(-3.15,-.55,1);pot(-2.72,-.3,.76);pot(-3.4,-.15,.62);
    for(let i=0;i<11;i++)add(ball(1,8),corn,size(.05,.13,.05),rz(.2*(rnd(i,1)-.5)),move(HX+.35+i*.12,1.06,HZ+1.1));
    // The tree, and a swing from its long branch.
    const trunk=curve([[3.35,-.05,-1.35,.3],[3.3,.7,-1.35,.2],[3.42,1.5,-1.3,.17],[3.3,2.3,-1.3,.13],[3.45,2.9,-1.3,.07]],8);add(tube(trunk,null,12),{ink:3,tone:.46,edge:.8,tex:(t,u,v)=>t*(.78+.4*noise(u*14,v*20,3))});
    const limb=curve([[3.36,1.75,-1.3,.12],[2.75,2.12,-1.05,.09],[2.0,2.3,-.75,.065],[1.45,2.42,-.6,.03]],8);add(tube(limb,null,9),{ink:3,tone:.46,edge:.8});
    const green={ink:2,tone:.62,edge:.8,rim:.1,tex:(t,u,v,X,Y,Z)=>t*(.72+.5*noise(X*13,Y*13+Z*9,5))};const leaf=(x,y,z,r,i)=>add(grid(34,20,(u,v)=>{const a=u*TAU,b=(v-.5)*PI,q=r*(1+.2*noise(cos(a)*2.4+x*5,sin(b)*2.6+sin(a)*2+z*3,3+i));return[x+q*cos(b)*cos(a),y+q*.84*sin(b),z-q*cos(b)*sin(a)];},{loopU:true}),green);
    [[3.4,3.35,-1.35,.95],[2.65,3.0,-1.2,.7],[4.15,3.0,-1.2,.72],[3.55,2.75,-.75,.6],[3.0,3.85,-1.5,.62],[3.95,3.75,-1.6,.6],[1.75,2.72,-.8,.4]].forEach((q,i)=>leaf(...q,i));
    // Low wall of stones at the back and the side.
    const rock=[0,1,2].map(i=>({ink:i===1?3:0,tone:(i===1?.7:1)+.1*i,edge:.9,tex:t=>D?t*.7:t+.22}));for(let i=0;i<26;i++){const u=i/25,x=mix(1.35,4.75,u),z=-2.35+.1*sin(i);for(let j=0;j<2;j++)add(ball(1,9),rock[floor(rnd(i,j)*3)],size(.15+.05*rnd(i,j,2),.1,.13),move(x+(j?.07:0),.1+j*.17,z));}
    // The mat, the book, the lamp, and the people around it.
    add(box(2.9,.035,1.75,.01),{ink:1,tone:.8,edge:.8,tex:(t,u,v,X,Y,Z)=>{const a=abs(((X*2.2)%1+1)%1-.5),b=abs(((Z*2.2)%1+1)%1-.5);return t*(a+b<.32?1.35:a+b<.42?.7:1);}},ry(.1),move(.35,.03,.75));
    const B=[ry(.1),move(.1,.06,.95)];for(const s of[-1,1])add(grid(14,6,(u,v)=>[s*u*.56,.05+.1*pow(sin(PI*pow(u,.5)),.9),mix(.36,-.36,v)]),{ink:0,tone:1.25,edge:.9,tex:(t,u,v)=>u>.14&&u<.88&&((v*7)%1)>.55&&v>.12&&v<.9?.2:t},...B);add(box(1.2,.05,.78,.01),{ink:1,tone:.6},...B);
    const L=[move(LAMP[0],.05,LAMP[2])],iron={ink:0,tone:.5,shine:.3,spec:.6,edge:.9};add(lathe([[0,0],[.17,0],[.19,.05],[.18,.17],[.1,.21],[.1,.25]],24),iron,...L);
    S.add(lathe(curve([[.09,.25],[.15,.36],[.12,.5],[.08,.58]],5),22),D?{ink:3,flat:1,tone:1.5,edge:.6,tex:()=>1.15,cast:false}:{ink:0,tone:1.3,spec:.6,tight:20,edge:.9},...L);add(lathe([[.1,.58],[.12,.6],[.07,.68],[0,.7]],20),iron,...L);
    for(const s of[-1,1])add(rod([s*.18,.12,0],[s*.16,.66,0],.016,5),iron,...L);add(tube([...Array(13)].map((_,i)=>{const a=i/12*PI;return[.16*cos(a),.66+.24*sin(a),0];}),.014,5),iron,...L);
    const who=(ink,x,z,turn,k,pose,hair=.18)=>{const o=[size(k),ry(turn),move(x,-.36*k+.05,z)];add(person({hip:1.5,knee:2.3,wide:.75,lean:.22,...pose}),{ink,tone:.72,rim:.12,edge:.9},...o);const lean=(pose&&pose.lean)??.22,h=[0,.46+.76*cos(lean),.76*sin(lean)];add(ball(1,14),{ink:3,tone:.62,edge:.8},size(.112,.136,.122),move(h[0],h[1],h[2]),...o);add(grid(20,8,(u,v)=>{const a=u*TAU,b=mix(-.05,PI/2,v);return[.13*cos(b)*cos(a),.15*sin(b),-.135*cos(b)*sin(a)];},{loopU:true}),{ink:0,tone:hair,edge:.8},rx(-.35),move(h[0],h[1]+.02,h[2]-.02),...o);if(pose&&pose.bun)add(ball(.075,10),{ink:0,tone:pose.bun},move(h[0],h[1]+.06,h[2]-.15),...o);};
    who(4,-.75,.62,1.15,1.12,{armL:.5,armR:.75,bendL:.9,bendR:.6,bun:1.2},1.15);
    who(0,.18,.12,.02,.86,{armL:.7,armR:.7,bendL:.5,bendR:.5,lean:.34});
    who(2,1.42,.55,-1.0,.84,{armL:.9,armR:.4,bendL:.3,bendR:.9,lean:.3});
    // Hens.
    const F=[{ink:0,tone:.4},{ink:1,tone:.9},{ink:3,tone:1},{ink:3,tone:.7}];
    const hen=(x,z,a,ink,k=1)=>{const skin={ink,tone:ink?.8:1.2},o=[size(k),ry(a),move(x,.02,z)];add(ball(1,14),{ink,tone:ink?.75:1.2,edge:.9,tex:(t,u,v)=>t*(.85+.25*(((u*9+v*4)%1)>.5))},size(.17,.15,.23),move(0,.24,0),...o);add(ball(.085,10),skin,move(0,.45,.18),...o);add(tube([[0,.3,.12,.09],[0,.44,.18,.06]],null,8),skin,...o);add(slab([[-.09,0],[.06,-.05],[.02,.2],[-.16,.22]],.05,.01),F[0],ry(-PI/2),move(0,.27,-.2),...o);add(ball(.035,6),F[1],size(.5,1.3,1.4),move(0,.54,.18),...o);add(ball(.03,6),F[2],size(.6,.6,1.6),move(0,.44,.27),...o);for(const s of[-1,1])add(rod([s*.05,.12,0],[s*.05,0,.02],.012,4),F[3],...o);};
    hen(-2.35,1.35,.9,1);hen(-1.75,1.75,2.2,0,.9);hen(2.9,1.2,-1.2,3);for(const[x,z,a]of[[2.45,1.55,-.6],[2.75,1.75,.4],[3.2,1.65,2]])hen(x,z,a,3,.42);
    // A bed of flowers along the front edge.
    const inks=[4,1,3,0,4,1],bloom=[0,1,2,3,4].map(ink=>({ink,tone:.95,edge:.6,fill:.3})),stalk={ink:2,tone:.6,edge:.5},eye={ink:3,tone:1.1,edge:.4};for(let i=0;i<44;i++){const s=i%2?1:-1,x=s*mix(2.1,4.75,rnd(i,1)),z=2.75-.09*pow(max(0,abs(x)-3.2),2.2)-.55*rnd(i,2),h=mix(.22,.52,rnd(i,3)),ink=inks[i%6];if(pow(abs(x)/5.2,5)+pow(abs(z)/2.95,5)>1)continue;
      add(rod([x,0,z],[x+.05*(rnd(i,4)-.5),h,z],.014,4),stalk);for(const q of[-1,1])add(petal(.2,.045,{nu:4,nv:6}),stalk,rz(q*.9),move(x,.05,z));
      for(let p=0;p<6;p++)add(petal(.13,.055,{nu:4,nv:5,cup:.3,curl:0}),bloom[ink],rx(1.1),ry(p/6*TAU),rx(.55),move(x,h,z));add(ball(.035,7),eye,move(x,h+.02,z+.02));}
    // The swing moves; so does the kite, by day.
    const K0=tall?[-2.6,5.2,-1]:[-4.3,4.25,-1],kite=slab([[0,.62],[.44,.05],[0,-.62],[-.44,.05]],.03,.008),kit={ink:(u,v)=>(u<.5)===(v<.54)?1:4,tone:.95,edge:.9,flat:0},plank=box(.56,.05,.2,.01),wd={ink:3,tone:.55,edge:.9};
    const sway=t=>P.calmTale?.1:Math.round(sin(t*1.35)*9)/9*.2,wind=t=>P.calmTale?0:Math.round(sin(t*.7)*8)/8;
    S.movingKey=t=>sway(t)+'|'+(D?0:wind(t));
    S.moving=t=>{const a=sway(t),o=[];for(const s of[-1,1])o.push([rod([0,0,0],[0,-1.72,0],.014,4),wd,move(s*.22,0,0),rx(a),move(2.05,2.24,-.74)]);o.push([plank,M(wd),move(0,-1.74,0),rx(a),move(2.05,2.24,-.74)]);if(!D)o.push([kite,kit,rz(.35+.12*wind(t)),ry(.3),move(K0[0]+.12*wind(t),K0[1]+.06*wind(t+1),K0[2])]);return o;};
    S.live=(g,t,k)=>{const{dotAt}=k,p=S.project;
      if(D){for(let i=0;i<70;i++){const x=rnd(i,1)*S.w,y=rnd(i,2)*S.h*(tall?.42:.6);dotAt(x,y,i%9?4:7,{ink:i%5?'blue':'amber',level:i%3?4:5,alpha:.2+.75*pow(.5+.5*sin(t*.8+i*1.9),2)*(1-y/S.h)});}
        for(let i=0;i<26;i++){const a=t*(.18+.1*rnd(i,3))+i,q=p([mix(-4.6,4.6,rnd(i,1))+.35*sin(a),.5+1.5*rnd(i,2)+.25*sin(a*1.7),mix(-.6,2.4,rnd(i,4))+.3*cos(a)]);dotAt(q[0],q[1],6,{ink:'amber',level:5,alpha:pow(max(0,sin(t*1.2+i*2.3)),2)});}
        const l=p([LAMP[0],.42,LAMP[2]]);for(let i=0;i<30;i++){const a=i/30*TAU+t*.06,r=(30+60*((i*.37+t*.16)%1));dotAt(l[0]+r*cos(a),l[1]+r*sin(a)*.86,5,{ink:'amber',level:4,alpha:.8*(1-(r-30)/60)});}
        const m=tall?[S.w*.16,S.h*.1]:[S.w*.12,S.h*.17],r=tall?46:54;for(let y=-r;y<=r;y+=6)for(let x=-r;x<=r;x+=6)if(x*x+y*y<r*r&&hypot(x-r*.42,y+r*.22)>r*.86)dotAt(m[0]+x,m[1]+y,7,{ink:'amber',level:5-(((x/6+y/6)&1)&&x<0&&y>0),alpha:.95});
      }else{const u=wind(t),s=[K0[0]+.12*u,K0[1]-.1,K0[2]],e=[.05,.52,.42];for(let i=0;i<74;i++){const v=i/73,q=p([mix(s[0],e[0],v),mix(s[1],e[1],v)-.55*sin(PI*v),mix(s[2],e[2],v)]);dotAt(q[0],q[1],3,{ink:'blue',level:2,alpha:.75});}
        const c=p([K0[0]-.18+.12*u,K0[1]-.62,K0[2]]);for(let i=1;i<9;i++)dotAt(c[0]-i*7+7*sin(t*2+i*.6),c[1]+i*13,9-(i%2)*3,{ink:i%2?'pink':'red',level:2,alpha:1-i*.07});
        const o=tall?[S.w*.84,S.h*.1]:[S.w*.885,S.h*.16],r=tall?40:46;for(let y=-r;y<=r;y+=5)for(let x=-r;x<=r;x+=5)if(x*x+y*y<r*r)dotAt(o[0]+x,o[1]+y,5.4,{ink:'amber',level:(x+y)/r>.9+.5*(((x/5+y/5)&1)-.5)?2:(x+y)/r<-.75+.4*(((x/5+y/5)&1)-.5)?4:3,alpha:1});
        for(let i=0;i<16;i++){const a=i/16*TAU+t*.05;for(let j=0;j<3;j++){const f=(j+((t*.6)%1))/3;dotAt(o[0]+(r+12+f*36)*cos(a),o[1]+(r+12+f*36)*sin(a),5,{ink:i%3?'amber':'red',level:i%3?3:2,alpha:sin(PI*f)});}}}
      // The words go round from the open book.
      const b=p([.1,.3,.95]);for(let i=0;i<22;i++){const f=(t*.16+rnd(i,1))%1,a=-PI/2+(rnd(i,2)-.5)*1.5;dotAt(b[0]+cos(a)*f*95,b[1]+sin(a)*f*88,6-2*f,{ink:['red','pink','amber'][i%3],level:D?3:2,alpha:sin(PI*f)*.9});}};
  }
  for(const tall of[false,true])P.define('yard'+(tall?':tall':''),{w:tall?900:1600,h:tall?860:760,faces:[],still:6,build:S=>build(S,{tall})});
})(globalThis);
