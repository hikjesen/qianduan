/* 003 · Seraph. Load this script once, then use <seraph-loop></seraph-loop>. */
(() => {
  'use strict';
  if (customElements.get('seraph-loop')) return;
  const TAU = 2*Math.PI, rad = Math.PI/180;
  const {sin,cos} = Math;
  const wrap = f => f - Math.floor(f);
  function polygon(c, points, filled = true) {
    c.beginPath();
    for (const [x,y] of points) c.lineTo(x,y);
    c.closePath();
    if (filled) c.fill();
    c.stroke();
  }
  function circle(c,r,fill = true) {
    c.beginPath(); c.arc(0,0,r,0,TAU);
    if (fill) c.fill();
    c.stroke();
  }
  function ring(c,count,angle,fn) {
    c.save(); c.rotate(angle);
    for(let i=0;i<count;i++){fn(i); c.rotate(TAU/count);}
    c.restore();
  }

  // The diagonal and axial vertices travel at different speeds.
  const field = [
    [77,100],[100,112],[124,126],[153,140],[183,152],[213,169],
    [242,212],[270,312],[295,412],[321,472],[346,514],[370,540],
    [394,552],[415,556],[436,559],[456,561],[474,562],[490,562],
    [505,561],[517,559],[526,556],[533,552],[538,547],[541,541]
  ];
  function backdrop(c,f) {
    c.save();
    c.strokeStyle='#293572'; c.lineWidth=1;
    c.lineCap="butt"; c.setLineDash([2,2]);
    const offset=1-wrap(f*4);
    for(let i=1;i<field.length-1;i++){
      const [x,y]=field[i], [dx,dy]=field[i+1];
      const a=x+(dx-x)*offset, b=y+(dy-y)*offset;
      c.globalAlpha=.82*Math.min(1,(i+offset-1)/4,field.length-1-i-offset);
      polygon(c,[[0,-b],[a,-a],[b,0],[a,a],[0,b],[-a,a],[-b,0],[-a,-a]],false);
    }
    c.restore();
  }

  // One primary, drawn in the moving coordinate system of the quill.
  // Three poses define the bend of each knot. u = 0 at mid-stroke.
  function plume(c,phase,scale) {
    const v=cos(phase), u=v/0.866025404;
    const at=(up,mid,down)=>mid+.5*u*(down-up+u*(down+up-2*mid));
    const tx=530.2-11.35*v-11.95*v*v;
    const ty=2.55+v*(-8+v*(1.9+v*(6.3+4.2*v*v)));
    const shoulder=at(-21,-61,-97), elbow=at(0,-48,-85);
    const ax=at(318,314,299), ay=at(7,-41,-87);
    const bx=at(399,398,388), by=at(4,-32,-64);
    const cx=at(461,466,454), cy=at(0,-22,-34);
    const dx=at(361,358,344), dy=at(55,17,-16);
    const ex=at(269,270,259), ey=at(60,19,-17);
    const base=at(81,44,10);
    const bend=at(-10,-54,-96);
    const angle=(-55+25*v)*rad;
    const pitch=(15*v+1)*rad;
    const tip=(x,y)=>[tx+x*cos(pitch)-y*sin(pitch),ty+x*sin(pitch)+y*cos(pitch)];
    c.save();
    c.rotate(angle);
    c.lineWidth=2.08/Math.pow(scale,.76);
    c.beginPath();
    c.moveTo(35,shoulder);
    c.quadraticCurveTo(107,shoulder-9,at(168,151,112),shoulder+3);
    c.bezierCurveTo(187,shoulder,237,bend+(elbow-bend)*.6,ax-12,ay-8);
    c.lineTo(bx-7,by-5);
    c.lineTo(cx-30,cy-14);
    c.bezierCurveTo(cx-13,cy-17,cx-16,cy-7,cx-23,cy-6);
    c.bezierCurveTo(cx-1,cy-11,cx+4,cy+1,cx-6,cy+4);
    c.lineTo(cx-21,cy+6);
    c.lineTo(...tip(-34,-18));
    c.bezierCurveTo(...tip(-8,-20),...tip(-9,-7),...tip(-30,-6));
    c.bezierCurveTo(...tip(10,-12),...tip(10,11),...tip(-20,7));
    c.lineTo(...tip(-37,6));
    c.quadraticCurveTo(...tip(-24,10),...tip(-27,16));
    c.lineTo(dx-3,dy);
    c.quadraticCurveTo(dx-2,dy+11,dx-31,dy+10);
    c.lineTo(ex-5,ey+12);
    c.quadraticCurveTo(218,base,158,base);
    c.quadraticCurveTo(151,base+7,111,base+4);
    c.lineTo(35,base);
    c.closePath(); c.fill(); c.stroke();
    c.beginPath();
    c.moveTo(ax-12,ay-8);
    c.bezierCurveTo(ax+3,ay-7,ax+4,ay+6,ax-13,ay+6);
    c.bezierCurveTo(ax+5,ay+8,ax+1,ay+21,ax-14,ay+20);
    c.lineTo(ax-22,ay+19);
    c.moveTo(bx-27,by+26);
    c.quadraticCurveTo(bx-14,by+17,bx-35,by+13);
    c.bezierCurveTo(bx-8,by+20,bx-2,by+7,bx-23,by+4);
    c.bezierCurveTo(bx+1,by+11,bx+5,by-2,bx-7,by-5);

    c.moveTo(101,shoulder-1);
    c.bezierCurveTo(194,shoulder+7,185,shoulder+15,151,shoulder+16);
    c.moveTo(115,base+3);
    c.bezierCurveTo(171,base+7,163,base-12,143,base-11);
    c.moveTo(ex-12,ey+13);
    c.quadraticCurveTo(ex+10,ey+9,ex-14,ey+2);
    c.bezierCurveTo(ex+7,ey+3,ex+4,ey-12,ex-20,ey-10);
    c.moveTo(dx-16,dy-7);
    c.quadraticCurveTo(dx+2,dy-6,dx-1,dy+3);
    c.moveTo(dx-6,dy-4);
    c.bezierCurveTo(dx+16,dy-5,dx+19,dy-16,dx,dy-18);
    c.moveTo(dx+7,dy-18);
    c.bezierCurveTo(dx+29,dy-16,dx+30,dy-29,dx+13,dy-30);
    c.stroke();
    c.setLineDash([7,8,3,6,3,7,7,6]);
    c.lineWidth=1.60/Math.pow(scale,.63);
    c.globalAlpha=.95;
    c.beginPath();
    c.moveTo(136,base-6);
    c.bezierCurveTo(201,base-6,ex-32,ey-1,ex-14,ey+2);
    c.moveTo(181,base-16);
    c.lineTo(ex-4,ey-6);
    c.quadraticCurveTo(dx-40,dy-2,dx-13,dy-7);
    c.moveTo(ex-5,ey+5);
    c.lineTo(dx-32,dy);
    c.moveTo(186,shoulder+10);c.lineTo(ax-10,ay+7);
    c.moveTo(225,shoulder+18);c.lineTo(ax-16,ay+16);
    c.moveTo(ax-1,ay+10);c.lineTo(bx-18,by+14);
    c.moveTo(ax-2,ay+19);c.lineTo(bx-30,by+21);
    c.moveTo(ax+28,ay+9);c.lineTo(bx+1,by+19);
    c.moveTo(bx+4,by+1);c.lineTo(cx-23,cy-5);
    c.moveTo(bx-7,by+13);c.lineTo(cx-21,cy+5);
    c.moveTo(dx+9,dy-7);c.lineTo(...tip(-64,4));
    c.moveTo(dx+21,dy-14);c.lineTo(...tip(-68,-5));
    c.moveTo(dx+27,dy-25);c.lineTo(...tip(-47,-10));
    c.moveTo(...tip(-56,-1));c.lineTo(...tip(-15,0));
    c.moveTo(dx-36,dy-7);c.lineTo(dx+8,dy-15);
    c.moveTo(ex-7,ey-9);c.lineTo(dx-31,dy-18);
    c.moveTo(bx-2,by+8);c.lineTo(cx-7,cy+1);
    c.stroke();
    c.restore();
  }
  function wings(c,t) {
    for(const [base,delay] of [[0,0],[81,Math.PI/2],[115,Math.PI]]){
      c.save();c.rotate(base*rad);
      for(let i=0;i<11;i++){
        plume(c,t+delay+i*TAU/24,.9**i);
        c.translate(-4,.8);c.scale(.9,.9);
      }
      c.restore();
    }
  }

  // Unwrapped bearings in one 60-degree sector, sampled at the dial's beats.
  const spokes=[
    [22,29,34,38,40,40,53,60], [24,30,37,43,48,53,57,62],
    [34,39,44,51,57,62,66,71], [51,54,59,65,71,76,84,88],
    [81,84,85,98,101,108,118,119], [108,109,109,131,132,147,148,148],
    [142,145,148,149,171,172,179,180], [153,157,160,163,186,187,191,191],
    [165,165,166,180,181,204,204,205], [173,179,180,194,194,205,211,211],
    [192,192,192,208,208,218,225,228], [199,204,205,220,221,231,237,239]
  ];
  function dial(c,t) {
    c.lineWidth=2;
    ring(c,6,Math.PI/2-t/2,()=>{
      c.beginPath(); c.roundRect(14,-8,151,16,8);c.fill();c.stroke();
    });
    circle(c,104);
    circle(c,96,false);
    ring(c,8,0,()=>{
      for(let i=0;i<3;i++){
        const x=68+i*9-7*sin(t*4)*cos(i*.45);
        polygon(c,[[x,0],[x+22,-32],[x+22,32]]);
      }
      c.beginPath();
      for(const x of [94,102]){
        c.moveTo(x,-20);c.lineTo(x,20);
      }
      c.stroke();
    });
    ring(c,2,t/2+Math.PI/2,()=>{
      c.save();c.translate(88,0); circle(c,9);circle(c,4);c.restore();
    });
    // Each pair of shutters shares an edge of the octagon. The points
    // pass through one another in the second half of the cycle.
    const h=135*cos(Math.PI/8), w=135*sin(Math.PI/8);
    const open=sin(t), angle=Math.asin(Math.abs(open));
    ring(c,8,Math.PI/8,()=>{
      polygon(c,[[h,-w],[h,w],[46,0]]);
      for(let j=3;j>=0;j--){
        const q=sin(Math.max(0,angle-j*Math.PI/8));
        if(q<=0) continue;
        const x=w*(1-q);
        c.globalAlpha=Math.min(1,q*25);
        polygon(c,[[h,-x],[h,x],[46,0]]);
        c.globalAlpha=1;
      }
    });
    if(open<0){
      const slope=(h-46)/w;
      const k=cos(Math.PI/8)+slope*sin(Math.PI/8);
      // Trim the chevrons at the sides of the eight windows.
      ring(c,8,0,()=>{
        c.save();
        c.beginPath();c.moveTo(135,0);c.lineTo(52,-17.3);c.lineTo(52,17.3);
        c.closePath();c.clip();
        for(let i=2;i>=1;i--){
          const y=(46+(h-46)*sin(Math.min(Math.PI/2,angle+i*Math.PI/8)))/k-23*Math.max(0,1-angle*3);
          const height=(slope*cos(Math.PI/8)-sin(Math.PI/8))/k;
          polygon(c,[[y+24*height,-24],[y,0],[y+24*height,24],[0,24],[0,-24]]);
        }
        c.restore();
      });
      const peak=46-(h-46)*open;
      const star=[];
      for(let j=0;j<16;j++){
        const r=j%2 ? peak : peak/k;
        star.push([r*cos(j*Math.PI/8),r*sin(j*Math.PI/8)]);
      }
      polygon(c,star);
    }
    circle(c,59);
    const step=12*t/TAU, k=Math.floor(step)%12, u=step%1;
    ring(c,6,0,()=>{
      c.beginPath();
      for(let i=0;i<8;i++){
        const sample=j=>spokes[(j+12)%12][i]+180*Math.floor(j/12);
        const x=sample(k),y=sample(k+1);
        const a=(y-sample(k-1))*.5, b=(sample(k+2)-x)*.5;
        const angle=rad*(x+u*(a+u*(3*(y-x)-2*a-b+u*(a+b-2*(y-x)))));
        const d=angle+.08*sin(t*2+i*.65);
        c.moveTo(29*cos(d),29*sin(d));c.lineTo(59*cos(angle),59*sin(angle));
      }
      c.stroke();
    });
    circle(c,29);circle(c,21);circle(c,14);
    ring(c,24,-t,()=>{c.beginPath();c.moveTo(14,0);c.lineTo(21,0);c.stroke();});
    circle(c,10);circle(c,5);
    c.save();c.fillStyle=c.strokeStyle;circle(c,3);c.restore();
  }

  function render(canvas,f) {
    const c=canvas.getContext('2d'), size=canvas.width;
    const t=TAU*wrap(f);
    c.save();
    c.setTransform(size/1080,0,0,size/1080,size/2,size/2);
    c.fillStyle='#000'; c.fillRect(-540,-540,1080,1080);
    c.lineCap='round'; c.lineJoin='round'; c.strokeStyle='#fff';
    backdrop(c,wrap(f));
    for(const side of [1,-1]){
      c.save();c.scale(side,1);
      wings(c,t);
      c.restore();
    }
    dial(c,t);
    c.restore();
  }

  class SeraphLoop extends HTMLElement {
    static observedAttributes=['duration','paused'];
    #canvas=document.createElement('canvas');
    #phase=0;
    #raf=0;
    #last=null;
    #visible=true;
    #motion=matchMedia('(prefers-reduced-motion: reduce)');
    #override=false;
    #resize=new ResizeObserver(()=>this.#size());
    #view=new IntersectionObserver(entries=>{
      this.#visible=entries.at(-1).isIntersecting; this.#sync();
    });
    constructor() {
      super();
      const root=this.attachShadow({mode:'open'});
      root.innerHTML='<style>:host{display:block;aspect-ratio:1;background:#000}canvas{display:block;width:100%;height:100%;object-fit:contain;touch-action:manipulation}</style>';
      root.append(this.#canvas);
    }
    get duration(){const d=Number(this.getAttribute('duration'));return Number.isFinite(d)&&d>0?d:4.004;}
    set duration(d){this.setAttribute('duration',d);}
    get phase(){return this.#phase;}
    set phase(f){
      if(!Number.isFinite(f))return;
      this.#phase=wrap(f); this.#last=null;
      render(this.#canvas,this.#phase);
    }
    get paused(){return this.hasAttribute('paused') || (this.#motion.matches && !this.#override);}
    pause(){this.setAttribute('paused','');}
    play(){this.#override=true;this.removeAttribute('paused');this.#sync();}
    toggle(){if(this.paused)this.play();else this.pause();}
    #click=()=>this.toggle();
    #key=e=>{
      if(!e.repeat && (e.key===' '||e.key==='Enter')){e.preventDefault();this.toggle();}
    };
    #size(){
      const edge=Math.min(this.clientHeight,this.clientWidth);
      const size=Math.max(1,Math.min(2160,Math.round(
        Math.max(edge*devicePixelRatio, Math.min(edge*2,1080))
      )));
      if(size!==this.#canvas.width || size!==this.#canvas.height){
        this.#canvas.width=this.#canvas.height=size;
        render(this.#canvas,this.#phase);
      }
    }
    #tick=now=>{
      if(this.#last!==null) this.#phase=wrap(this.#phase+(now-this.#last)/(1000*this.duration));
      this.#last=now;render(this.#canvas,this.#phase);
      this.#raf=requestAnimationFrame(this.#tick);
    };
    #preference=()=>{this.#override=false;this.#sync();};
    #sync=()=>{
      cancelAnimationFrame(this.#raf);this.#last=null;
      if(!this.isConnected)return;
      this.setAttribute('aria-label',this.paused?'播放六翼动画':'暂停六翼动画');
      if(!this.paused && !document.hidden && this.#visible) this.#raf=requestAnimationFrame(this.#tick);
    };
    attributeChangedCallback(){this.#sync();}
    connectedCallback(){
      if(!this.hasAttribute('tabindex'))this.tabIndex=0;
      this.setAttribute('role','button');
      this.addEventListener('click',this.#click);
      this.addEventListener('keydown',this.#key);
      document.addEventListener('visibilitychange',this.#sync);
      this.#motion.addEventListener('change',this.#preference);
      this.#view.observe(this);this.#resize.observe(this);
      this.#size();this.#sync();
    }
    disconnectedCallback(){
      cancelAnimationFrame(this.#raf);
      this.#resize.disconnect();this.#view.disconnect();
      this.removeEventListener('click',this.#click);
      this.removeEventListener('keydown',this.#key);
      this.#motion.removeEventListener('change',this.#preference);
      document.removeEventListener('visibilitychange',this.#sync);
    }
  }
  customElements.define('seraph-loop',SeraphLoop);
})();
