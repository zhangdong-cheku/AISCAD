import { Vector3 } from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import type { SimPreparedGeometry } from './simGraphBuilder';

export type Pt = [number,number,number];
export const tau = Math.PI*2;
const {sin,cos,hypot,acos,tan} = Math;
export const series = <T>(n:number, f:(i:number)=>T) => Array.from({length:n},(_,i)=>f(i));
const rounded = (n:number)=>Math.round(n*1e5)/1e5;

// Each convex piece is actual OpenSCAD geometry. Its point list is also
// the collision hull, including the sloping sides of each tooth.
export function compound(name:string, pieces:Pt[][], bore=0) {
  const mesh = pieces.map(points=>{
    const vertices = points.map(p=>new Vector3(...p.map(rounded)));
    const hull = new ConvexHull().setFromPoints(vertices);
    const faces = hull.faces.map(f=>{
      const e=f.edge;
      return [e,e.prev,e.next].map(h=>vertices.indexOf(h.head().point));
    });
    return 'polyhedron(points='+JSON.stringify(vertices.map(v=>v.toArray()))+',faces='+JSON.stringify(faces)+');';
  });
  return `module ${name}(){
  difference(){
    union(){
${mesh.join('\n')}
    }
    ${bore ? 'cylinder(d='+bore+',h=70,center=true,$fn=32);' : ''}
  }
}`;
}

export function compoundHulls(source:string) {
  const parts: number[][]=[];
  let copies=0, spacing=0;
  for (const line of source.split('\n')) {
    const repeat=/^for\(t=\[-(\d+):\d+\]\) translate\(\[t\*([\d.]+),0,0\]\)\{/.exec(line);
    if(repeat) { copies=Number(repeat[1]); spacing=Number(repeat[2]); }
    if(copies>60) throw Error('螺纹圈数过多');
    if (!line.startsWith('polyhedron(points=[')) continue;
    const end=line.indexOf(',faces=');
    if(end<0) continue;
    const points=JSON.parse(line.slice('polyhedron(points='.length,end));
    if(!Array.isArray(points) || !points.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite))) {
      throw Error('无效的凸多面体坐标');
    }
    for(let i=-copies;i<=copies;i++) parts.push(points.flatMap(([x,y,z]:Pt)=>[x+i*spacing,z,y]));
  }
  return parts;
}

export function bevel(name:string,n:number,other:number,mod:number,phase:number,bore:number) {
  const r=n*mod/2, d=other*mod/2, ca=d/hypot(r,d), sa=r/hypot(r,d);
  const pressure=24*Math.PI/180, inv=(a:number)=>tan(a)-a;
  const section = (h:number,k:number,phi:number):Pt=>{
    const rad=(r+h*ca)*k;
    return [rad*cos(phi),rad*sin(phi),d*(1-k)+h*sa*k];
  };
  const blank = [.73,1.09].flatMap(k=>series(64,i=>section(-1.04*mod,k,tau*i/64)));
  const teeth = series(n,i=>[.74,1.08].flatMap(k=>[-1,1].flatMap(sign=>series(11,j=>{
    const h=mod*(-1.12+j*.19);
    const a=acos(Math.min(1,cos(pressure)*r/(r+h*ca)));
    const half=tau/(4*n)-.045/r+(inv(pressure)-inv(a))/ca;
    return section(h,k,(i+phase)*tau/n+sign*half);
  }))));
  return compound(name,[blank,...teeth],bore);
}

export const ringSource = `module rt_internal(teeth=36, mod=1.6, h=9, wall=4) {
  pitch=teeth*mod/2;
  root=pitch+1.18*mod;
  function inv(a)=tan(a)*180/PI-a;
  function flank(r,s)=let(a=s*(90/teeth-0.045/pitch*180/PI-inv(24)+inv(acos(min(1,pitch*cos(24)/r)))))
    [r*cos(a),r*sin(a)];
  linear_extrude(height=h,center=true) union(){
    difference(){
      circle(r=root+wall,$fn=teeth*4);
      circle(r=root,$fn=teeth*8);
    }
    for(i=[0:teeth-1]) rotate(i*360/teeth)
      polygon(concat([for(n=[0:8]) flank(root+.08-1.95*mod*n/8,-1)],
                     [for(n=[8:-1:0]) flank(root+.08-1.95*mod*n/8,1)]));
  }
}`;

// Preserve holes and internal teeth. Extrude the actual cap triangles,
// merging adjacent faces only where their union is convex.
export function prisms(g:SimPreparedGeometry) {
  const {indices:f,verticesMm:v,localBoxMm:{min,max}}=g;
  const cap=(i:number)=>Math.abs(v[i*3+1]-max.y)<.001;
  const polys:number[][]=[];
  const edges=new Map<string,number[]>();
  const key=(a:number,b:number)=>a+'_'+b;
  const convex=(p:number[])=>{
    let sign=0;
    for(let i=0;i<p.length;i++){
      const a=3*p[i], b=3*p[(i+1)%p.length], c=3*p[(i+2)%p.length];
      const cross=(v[b]-v[a])*(v[c+2]-v[a+2])-(v[b+2]-v[a+2])*(v[c]-v[a]);
      if(Math.abs(cross)<1e-6) continue;
      if(sign*cross<0) return false;
      sign=Math.sign(cross);
    }
    return sign!==0;
  };
  for(let i=0;i<f.length;i+=3){
    let p=[f[i],f[i+1],f[i+2]];
    if(!p.every(cap) || !convex(p)) continue;
    for(let k=0;k<p.length;k++){
      const a=p[k], b=p[(k+1)%p.length], q=edges.get(key(b,a));
      if(!q?.length) continue;
      const j=q.indexOf(b);
      const joined=[...p.slice(k+1),...p.slice(0,k),...q.slice(j+1),...q.slice(0,j)];
      if(!convex(joined)) continue;
      q.length=0;
      p=joined;
      k=-1;
    }
    polys.push(p);
    p.forEach((a,k)=>edges.set(key(a,p[(k+1)%p.length]),p));
  }
  return polys.filter(p=>p.length).map(p=>p.flatMap(a=>[v[a*3],min.y,v[a*3+2],v[a*3],max.y,v[a*3+2]]));
}

// Inward offset of the path of an outer pin in the disc frame.
export const cycloidSource = `module rt_cycloid(lobes=10, pitch_r=23, ecc=1.4, h=7, roller=1.9) {
  N=lobes+1;
  function point(t)=let(
    dx=-pitch_r*sin(t)+ecc*N*sin(N*t),
    dy=pitch_r*cos(t)-ecc*N*cos(N*t),
    k=(roller+0.035)/norm([dx,dy]))
    [pitch_r*cos(t)-ecc*cos(N*t)-k*dy,pitch_r*sin(t)-ecc*sin(N*t)+k*dx];
  linear_extrude(height=h,center=true) difference(){
    polygon([for(a=[0:1:359]) point(a)]);
    circle(r=4.65,$fn=40);
    for(i=[0:5]) rotate(i*60) translate([11.2,0]) circle(r=2.1+ecc+.07,$fn=48);
  }
}`;

export function cylinder(r:number,h:number,x=0,segments=32):Pt[]{
  return [-1,1].flatMap(s=>series(segments,(i):Pt=>[x+s*h/2,r*cos(tau*i/segments),r*sin(tau*i/segments)]));
}

// A trapezoidal flight built from overlapping sectors. Each sector has
// two sloped flanks. Its axial displacement is set by geometry alone.
function flight(r0:number,r1:number,pitch:number,w0:number,w1:number,phase:number) {
  const count=24;
  return series(count,i=>[i-.001,i+1.001].flatMap(k=>{
    const a=k*tau/count+phase;
    return [[r0,w0],[r1,w1]].flatMap(([r,w])=>[-1,1].map((s):Pt=>
      [pitch*(k/count+s*w),r*cos(a),r*sin(a)]));
  }));
}

export function screw(r:number,h:number,pitch:number,worm=false){
  const n=Math.floor((h/2-pitch*.35)/pitch);
  const core=r-(worm?3.5:1.65);
  const ridge=flight(core-.06,r,pitch,worm ? .34 : .285,worm ? .1 : .14,worm?Math.PI:0);
  // Store the repeating section once so the editable project stays small.
  const mesh=compound('rt_compound_thread',[cylinder(core,h),...ridge]);
  const start=mesh.indexOf('polyhedron',mesh.indexOf('polyhedron')+1);
  return mesh.slice(0,start)+'for(t=[-'+n+':'+n+']) translate([t*'+pitch+',0,0]){\n'+
    mesh.slice(start).replace('\n    }','\n}\n    }');
}

export const internalThread=compound('rt_compound_nut', flight(4.08,5.65,4,.115,.185,0));

// Teeth are centred between the neighbouring rollers. Polygon pitch,
// including the straight spans, determines the initial assembly only.
export function pulley(name:string,n:number,p:number,h:number){
  const radius=p/(2*sin(Math.PI/n));
  const polar=(r:number,t:number,a:number,z:number):Pt=>[r*cos(a)-t*sin(a),r*sin(a)+t*cos(a),z];
  const blank=[-h,h].flatMap(z=>series(64,i=>polar(radius-p*.25,0,tau*i/64,z)));
  const teeth=series(n,i=>[-h,h].flatMap(z=>[-1,1].flatMap(s=>
    [[-.29,.234],[.105,.16]].map(([x,y])=>polar(radius+x*p,y*s*p,tau*(i+.5)/n,z)))));
  return compound(name,[blank,...teeth],5);
}

export function linkGeometry(p:number,h:number,belt:boolean){
  const pin=[-h-.55,h+.55].flatMap(z=>series(20,(i):Pt=>[.223*p*cos(tau*i/20),.223*p*sin(tau*i/20),z]));
  const plates=[-1,1].map(s=>[0,p].flatMap(x=>[-1,1].flatMap(y=>[h+.22,h+.92].map((z):Pt=>[x,y*p*.18,z*s]))));
  if(belt) {
    plates.push([0,p].flatMap(x=>[.16,.32].flatMap(y=>[-h-.5,h+.5].map((z):Pt=>[x,y*p,z]))));
  }
  return compound('rt_compound_link',[pin,...plates]);
}

export function drumSource(){
  const spin=(p:Pt):Pt=>[p[0],p[1],p[2]-16];
  return compound('rt_compound_drum',[
    cylinder(11,24,0,72),cylinder(17,2,-12),cylinder(17,2,12),cylinder(3,17,20),
    ...[14,17,-14,-17].map(x=>cylinder(12.2,1,x*.5)),
    [24,28].flatMap(x=>[-2,2].flatMap(y=>[-17,1].map((z):Pt=>[x,y,z]))),
    cylinder(2.6,11,31).map(spin),
  ]);
}

export function ropeLink(length:number){
  return compound('rt_compound_rope',[[0,-length].flatMap(z=>
    series(12,(i):Pt=>[cos(tau*i/12),sin(tau*i/12),z]))]);
}

// Each radial shoe is returned by its own spring and pushed out by the cam.
export function flexTooth(){
  return compound('rt_compound_flex',[
    [-4,4].flatMap(z=>[-1,1].flatMap(s=>
      [[0,.2],[.3,.94],[2.58,1.26],[4.68,.39]].map(([x,w]):Pt=>[x,w*s,z]))),
  ]);
}
