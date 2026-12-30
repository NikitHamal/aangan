// Paper kites for the end of the homepage. A name picks the cut and the papers, a place in the flock the pattern and
// the tail; the papers come from the site's five inks. Everything is worked out per dot and printed with an ordered dither. No image files.
(root => {
  'use strict';
  const {sin,cos,abs,sqrt,min,max,floor,ceil,round,exp,pow,atan2,PI}=Math;
  const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v,mix=(a,b,t)=>a+(b-a)*t,step=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
  const rnd=(x,y=0,s=0)=>{let h=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul(s|0,1274126177);h=Math.imul(h^h>>>13,1274126177);h=Math.imul(h^h>>>16,2246822519);return((h^h>>>15)>>>0)/4294967296;};
  // One tile of print order, looked up instead of worked out for every dot.
  const ORDER=new Float32Array(16384);for(let y=0;y<128;y++)for(let x=0;x<128;x++){let v=0;for(let b=4,w=1;b;b>>=1,w*=4)v+=w*((x&b?2:0)^(y&b?3:0));ORDER[y<<7|x]=.74*(v+.5)/64+.26*rnd(x,y,77);}
  const smooth=d=>{const t=clamp(d);return t*t;};
  const hex=h=>{const n=parseInt(h.slice(1),16);return(255<<24|(n&255)<<16|(n&65280)|n>>16)>>>0;};
  // Six tones for each paper, dark to light. At night the papers glow as if lit from behind.
  const PAPER={
    light:{blue:['#0d1450','#1f2f8a','#3550b8','#6f86d8','#a9b8ee','#dfe6fd'],red:['#4a0716','#97102e','#d11f45','#ec4d68','#f79aa8','#fddfe3'],green:['#0b3322','#17603b','#2c8a55','#63b182','#a5d6b6','#dff2e5'],amber:['#5a2c02','#a85a08','#e08a1a','#f3b04c','#fad592','#fef0d4'],pink:['#5c0f3b','#a3296c','#d6559b','#ea8cbd','#f5bcd9','#fde5f1'],paper:['#4a4238','#8b7f6d','#c9bda6','#e6dcc6','#f4eddc','#fffaf0']},
    dark:{blue:['#101c55','#2440a8','#3f66e6','#6f92ff','#a6bdff','#e3eaff'],red:['#560a1c','#b0183a','#f03259','#ff6a80','#ffa9b2','#ffe4e4'],green:['#0b3a28','#197a4b','#2fb373','#66d69a','#a9efc6','#e2fcec'],amber:['#5e2d05','#b9640a','#f59a24','#ffbd58','#ffdc9a','#fff3d8'],pink:['#5f1142','#b5307c','#ee62ae','#ff98ca','#ffc6e2','#ffe9f5'],paper:['#4b4660','#8a83a6','#c9c2dc','#e6e0f0','#f5f1fa','#ffffff']}};
  // Papers that sit well together: the first is the kite's own, the others its pattern.
  const SETS={red:[['paper','blue'],['blue','paper'],['amber','paper']],blue:[['paper','red'],['amber','paper'],['red','paper']],amber:[['red','paper'],['blue','paper'],['paper','red']],green:[['paper','amber'],['amber','paper'],['red','paper']],pink:[['blue','paper'],['paper','red'],['red','amber']]},NAMES=['red','blue','amber','green','pink'];
  // `n` is the model's place in the list, counted from the oldest: neighbours never share a pattern or a tail.
  function design(name,n=0,ink='') {
    let s=11;for(const c of String(name))s=Math.imul(s^c.charCodeAt(0),16777619)>>>0;s%=99991;const u=k=>rnd(s,k,17),a=NAMES.includes(ink)?ink:NAMES[(n*2+1)%5],[b,c]=SETS[a][floor(u(2)*3)];
    return{seed:s,inks:[a,b,c],pattern:(n*3+7)%8,tail:(n+1)%3,wide:mix(.94,1.08,u(7)),phase:u(8)*6.28};
  }
  // Which paper lies at a spot. u and v run -1 to 1 across and down the diamond.
  const PATTERNS=[
    (u,v)=>{const vv=v+.02,r=sqrt(u*u+vv*vv),k=(atan2(vv,u)/PI*4+8.5)%1;return r<.09?2:r<.40*(.62+.38*sin(k*PI))+.06?1:r<.47?2:0;}, // a rosette
    (u,v)=>u*v>0?(u*u+v*v<.04?2:0):(u*u+v*v<.04?2:1),                                                                              // quarters
    (u,v)=>{const d=abs(u)+abs(v);return d<.2?1:d<.36?2:d<.60?0:d<.74?1:0;},                                                       // rings
    (u,v)=>{const q=(v+abs(u)*.75)*3.2+8,d=q%1;return v+abs(u)*.75<-.5?0:d<.5?0:floor(q)%2?1:2;},                                  // chevrons
    (u,v)=>{const x=u+v,y=u-v;return abs(x)<.13||abs(y)<.13?2:(x>0)===(y>0)?0:1;},                                                // a cross of bands
    (u,v)=>{const s=.10*sin(u*7);return v<-.12+s?0:v<.14+s?2:1;},                                                                  // a wave
    (u,v)=>{if(abs(u)+abs(v)>.78)return 0;const a=floor((u+v)*2.56+20),b=floor((u-v)*2.56+20);return(a+b)%2?0:a%2?1:2;},           // small diamonds
    (u,v)=>{const a=abs(u);return a<.08||a>.34&&a<.45?2:a<.34?1:0;},                                                               // standing stripes
  ];
  // `at` draws one kite into out. x,y is its middle, r half its height in dots, lean its turn, sway how hard the wind blows.
  function painter(W,H,dark,out=new Uint32Array(W*H)) {
    const set=PAPER[dark?'dark':'light'],ramps={};for(const k in set)ramps[k]=set[k].map(hex);const stick=hex(dark?'#f2dcae':'#5b3412'),thread=hex(dark?'#93a5d8':'#3a4478');
    const dot=(r,v,t)=>{const j=floor(clamp(v)*5.4+t-.2);return r[j<0?0:j>5?5:j];};
    const put=(x,y,c)=>{x=round(x);y=round(y);if(x>=0&&y>=0&&x<W&&y<H)out[y*W+x]=c;};
    function string(x0,y0,x1,y1,sag,fade) {const dx=x1-x0,dy=y1-y0,n=ceil(sqrt(dx*dx+dy*dy)*1.2);for(let i=0;i<=n;i++){const s=i/n,sn=sin(s*PI),x=x0+dx*s+sag*sn,y=y0+dy*s+abs(sag)*.4*sn;if(fade&&rnd(i,3,5)<step(fade,1,s))continue;put(x,y,thread);}}
    // A strip of paper that trails from (x,y): it shows its other side wherever it turns over.
    function ribbon(x,y,len,w,t,k,front,back,blow,side) {
      const n=ceil(len*1.25);let px=x,py=y;for(let i=0;i<n;i++){const s=i/n,amp=len*.13*s*(1+.5*blow),ph=s*7.2-t*(2.1+blow)+k,cx=x+amp*sin(ph)+side*len*.18*s,cy=y+len*s*(1-.1*blow)+amp*.12*cos(ph*1.3),tx=cx-px,ty=cy-py,q=sqrt(tx*tx+ty*ty)||1,turn=cos(ph+.5),hw=w*(.42+.58*abs(turn))*(1-.35*s),rm=turn>0?front:back;px=cx;py=cy;if(!i)continue;
        const end=s>.93?abs((s-.93)/.07):0,iq=1/q,nx=-ty*iq,ny=tx*iq,ihw=1/hw,baseV=.50+.26*turn*sin(ph)+.18*abs(turn);
        for(let o=-hw;o<=hw;o+=.5){const oh=o*ihw;if(end&&abs(oh)<end)continue;const X=round(cx+nx*o),Y=round(cy+ny*o);if(X<0||Y<0||X>=W||Y>=H)continue;const oh2=oh*oh;out[Y*W+X]=dot(rm,baseV-.22*oh2*oh2,ORDER[(Y&127)<<7|X&127]);}}
    }
    function kite(d,{x,y,r,lean=0,yaw=0,t=0,blow=0,tie=null,sag=0,fade=0}) {
      const c=cos(lean),s=sin(lean),rx=r*.98*d.wide*cos(yaw),ry=r,irx=1/rx,iry=1/ry,[A,B,C]=d.inks.map(k=>ramps[k]),pat=PATTERNS[d.pattern],W2=(u,v)=>[x+u*rx*c-v*ry*s,y+u*rx*s+v*ry*c],foot=W2(0,1);
      // Behind the paper: the tail.
      if(d.tail===1){ribbon(foot[0],foot[1],r*1.25,r*.085,t,d.phase,B,C,blow,.2);}
      if(d.tail===2){const a=W2(-.49,.44),b=W2(.49,.44);ribbon(a[0],a[1],r*1.0,r*.062,t,d.phase,B,C,blow,-.1);ribbon(b[0],b[1],r*1.0,r*.062,t,d.phase+1.4,B,C,blow,.35);}
      const R=ceil(max(rx,ry)*1.36),x0=max(0,floor(x-R)),x1=min(W-1,ceil(x+R)),y0=max(0,floor(y-R)),y1=min(H-1,ceil(y+R)),lx=.55*sin(yaw+.5),hem=2.4/r,px=1/r,syaw=.7*sin(yaw),cIr=c*irx,sIr=s*irx,sIy=-s*iry,cIy=c*iry,flutA=.030*(1+blow),flutT=t*7*(1+.4*blow);
      for(let Y=y0;Y<=y1;Y++){const dy=Y+.5-y,rowO=Y*W,oy=(Y&127)<<7;for(let X=x0;X<=x1;X++){
        const dx=X+.5-x,u=dx*cIr+dy*sIr,v=dx*sIy+dy*cIy,au=abs(u),av=abs(v);if(au+av>1.13&&!(d.tail===0&&v>.8&&v<1.3))continue;
        // The lower edges are only paper, so they flutter; the upper ones are drawn tight and bow outwards a little.
        let d1=au+av;if(d1>.84){const q=.053*sin((au>1?1:au)*PI);d1+=v<0?-q:flutA*sin(au*9-flutT+(u<0?1.7:0))*step(0,.5,v)*step(1,.55,v)+.94*q;}
        let rm,val;
        if(d1<=1){const k=pat(u,v);rm=k===0?A:k===1?B:C;
          // Bulge towards us between the sticks, crease along them, light from the upper left.
          const bow=v+.42-.40*(1-u*u),bend=-.62*u+syaw,w1=u/.035,w2=bow/.04;
          val=.60-.10*bend-.12*v+.11*(1-au*sqrt(au))+lx*.12*u;if(dark){const sm=smooth(d1);val=val*.86+.05+.20*(1-sm)-.16*sm;}if(w1*w1<6)val-=.16*exp(-w1*w1);if(w2*w2<6)val-=.07*exp(-w2*w2);
          if(1-d1<hem)val-=.26;if(au<px*.75&&v>-.99){out[rowO+X]=stick;continue;}if(abs(bow)<px*.75&&au<.985){out[rowO+X]=stick;continue;}
        }else if(d.tail===0&&v>.80&&v<1.30&&au<(v-.80)*.58){const q=(v-.80)/.5;rm=floor(q*4)%2?C:B;val=.56+.14*sin(u*22+t*5)-(1.30-v<hem||(v-.80)*.58-au<hem?.24:0);}
        else continue;
        out[rowO+X]=dot(rm,val,ORDER[oy|X&127]);
      }}
      // Two bridle threads meet in a knot, and the line runs down from there.
      if(tie){const a=W2(0,-.40),b=W2(0,.42),k=W2(.06+.05*sin(t*.9),.05);string(a[0],a[1],k[0],k[1],0,0);string(b[0],b[1],k[0],k[1],0,0);string(k[0],k[1],tie[0],tie[1],sag,fade);for(let q=-1;q<=1;q++)for(let e=-1;e<=1;e++)put(k[0]+q,k[1]+e,thread);}
    }
    return{out,kite,clear:()=>out.fill(0)};
  }
  root.ConsicaKites={design,painter};
})(globalThis);
