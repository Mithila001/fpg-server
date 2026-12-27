const cache=new Map<string,string>();
export function visualizationColor(name:string):string {
  const cached=cache.get(name);
  if(cached)return cached;
  const value=getComputedStyle(document.documentElement).getPropertyValue(`--viz-${name}`).trim();
  if(!value) throw new Error(`Missing visualization color token: --viz-${name}`);
  cache.set(name,value);
  return value;
}
