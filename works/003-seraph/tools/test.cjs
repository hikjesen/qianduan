// Run under Node with @napi-rs/canvas. The simulated clock never sleeps.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {createCanvas} = require('@napi-rs/canvas');
const root = path.resolve(__dirname,'..');
const script = fs.readFileSync(path.join(root,'seraph.js'),'utf8');
const page = fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.match(page, /<script src="seraph.js"><\/script>/);
assert.doesNotMatch(script, /\b(fetch|XMLHttpRequest|WebSocket|VideoFrame)\b/);
if(process.argv[2]) {
  const bundle = fs.readFileSync(process.argv[2],'utf8');
  assert.equal(bundle,page.replace('<script src="seraph.js"></script>','<script>\n'+script+'</script>'));
}
const media = new EventTarget(), document = new EventTarget(), callbacks=new Map();
document.createElement = tag=>{assert.equal(tag,'canvas');return createCanvas(300,150);};
let seq=0, Loop;
class Host extends EventTarget {
  isConnected=true;
  attrs=new Map();
  attachShadow(){return {append:node=>{this.output=node;}};}
  hasAttribute(name){return this.attrs.has(name);}
  getAttribute(name){return this.attrs.get(name)??null;}
  setAttribute(name,val){
    this.attrs.set(name,String(val));
    if(Loop.observedAttributes.includes(name))this.attributeChangedCallback();
  }
  removeAttribute(name){if(this.attrs.delete(name))this.attributeChangedCallback();}
}
class Observer {observe(){} disconnect(){}}
vm.runInNewContext(script,{
  HTMLElement:Host, document, devicePixelRatio:2,
  customElements:{get:()=>Loop,define:(name,cls)=>{assert.equal(name,'seraph-loop');Loop=cls;}},
  matchMedia:()=>media, ResizeObserver:Observer, IntersectionObserver:Observer,
  requestAnimationFrame:cb=>{callbacks.set(++seq,cb);return seq;},
  cancelAnimationFrame:id=>callbacks.delete(id)
});
function frame(t) {
  assert.equal(callbacks.size,1);
  const [id,cb]=callbacks.entries().next().value;
  callbacks.delete(id);cb(t);
}
for (const edge of [390,844]) {
  media.matches=true;
  const el=new Loop();
  el.clientWidth=el.clientHeight=edge;
  el.connectedCallback();
  assert.equal(el.output.width,edge*2);
  assert.equal(callbacks.size,0);
  const pixels=()=>el.output.getContext('2d').getImageData(0,0,edge*2,edge*2).data;
  const first=pixels();
  assert(first.some((x,i)=>i%4===0&&x>220));
  el.dispatchEvent(new Event('click'));
  frame(0);frame(1001);
  assert(Math.abs(el.phase-.25)<1e-10);assert.notDeepEqual(first,pixels());
  el.dispatchEvent(Object.assign(new Event('keydown'),{key:' '}));
  assert.equal(callbacks.size,0);
  el.phase=1;assert.deepEqual(first,pixels());
  el.phase=-.5;assert.equal(el.phase,.5);
  el.duration=2;el.play();frame(1200);frame(2200);
  assert.equal(el.phase,0);
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(callbacks.size,0);
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));
  frame(8000);assert.equal(el.phase,0);
  el.isConnected=false;el.disconnectedCallback();assert.equal(callbacks.size,0);
  console.log(edge,'px passed');
}
