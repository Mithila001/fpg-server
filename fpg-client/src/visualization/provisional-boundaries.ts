import type { Point } from "./floor-plan";

const area=(points:Point[])=>points.reduce((sum,point,index)=>sum+point.x*points[(index+1)%points.length].y-points[(index+1)%points.length].x*point.y,0)/2;
const center=(points:Point[])=>points.reduce((sum,point)=>({x:sum.x+point.x/points.length,y:sum.y+point.y/points.length}),{x:0,y:0});

function simple(points:Point[]){
  if(points.length<3||Math.abs(area(points))<.001)return false;
  // ponytail: midpoint self-intersection detection is quadratic per candidate room; use a sweep-line check only if room contours become large.
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];if(Math.hypot(a.x-b.x,a.y-b.y)<.001)return false;
    for(let j=i+1;j<points.length;j++){
      if(j===i||(j+1)%points.length===i||(i+1)%points.length===j)continue;
      const c=points[j],d=points[(j+1)%points.length],cross=(p:Point,q:Point,r:Point)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
      if(cross(a,b,c)*cross(a,b,d)<-.001&&cross(c,d,a)*cross(c,d,b)<-.001)return false;
    }
  }
  return true;
}

export function alignCompatibleBoundary(from:Point[],target:Point[],limit:number):Point[]|null {
  if(from.length!==target.length||Math.sign(area(from))!==Math.sign(area(target)))return null;
  const fromCenter=center(from),targetCenter=center(target),fromArea=Math.abs(area(from)),targetArea=Math.abs(area(target));
  if(!fromArea||targetArea/fromArea<.4||targetArea/fromArea>2.5||Math.hypot(fromCenter.x-targetCenter.x,fromCenter.y-targetCenter.y)>limit*.3)return null;
  let best:Point[]|null=null,bestCost=Infinity;
  for(let shift=0;shift<target.length;shift++){
    const candidate=target.map((_,index)=>target[(index+shift)%target.length]);
    const cost=candidate.reduce((sum,point,index)=>sum+(point.x-from[index].x)**2+(point.y-from[index].y)**2,0);
    if(cost<bestCost){bestCost=cost;best=candidate;}
  }
  if(!best||Math.sqrt(bestCost/best.length)>limit*.45)return null;
  const turn=(points:Point[],index:number)=>{const a=points[index],b=points[(index+1)%points.length],c=points[(index+2)%points.length],value=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);return Math.abs(value)<.001?0:Math.sign(value);};
  if(from.some((_,index)=>turn(from,index)!==turn(best!,index)))return null;
  const midpoint=from.map((point,index)=>({x:(point.x+best![index].x)/2,y:(point.y+best![index].y)/2}));
  return simple(midpoint)?best:null;
}
