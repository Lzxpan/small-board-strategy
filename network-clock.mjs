// Network timestamps follow this site's HTTPS Date header, not the device clock.
// Peer timestamps are never used to adjust our clock.
export async function createNetworkClock({url,fetcher=globalThis.fetch,monotonic=()=>performance.now(),wall=()=>Date.now(),origin=globalThis.location?.origin}={}){
 const fallback=reason=>({now:wall,source:'device-fallback',reason,offsetMs:0,roundTripMs:0});
 if(!url||typeof fetcher!=='function')return fallback('no-time-source');
 let endpoint;
 try{
  endpoint=new URL(url);
  if((origin&&endpoint.origin!==origin)||!(['https:'].includes(endpoint.protocol)||(endpoint.protocol==='http:'&&['localhost','127.0.0.1'].includes(endpoint.hostname))))return fallback('invalid-time-origin');
 }catch{return fallback('invalid-time-origin');}
 endpoint.search='';endpoint.searchParams.set('network-clock',crypto.randomUUID());endpoint.hash='';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000),start=monotonic();
 try{
  const response=await fetcher(endpoint.href,{method:'HEAD',cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
  const end=monotonic(),date=Date.parse(response.headers.get('Date')||'');
  const age=Number(response.headers.get('Age')||0);
  if(!response.ok||!Number.isFinite(date)||!Number.isFinite(age)||age<0||age>86400)return fallback('invalid-server-date');
  const roundTripMs=Math.max(0,end-start),anchor=date+age*1000+500+roundTripMs/2;
  return{now:()=>anchor+Math.max(0,monotonic()-end),source:'same-origin-http-date',reason:'synchronized',offsetMs:Math.round(anchor-wall()),roundTripMs:Math.round(roundTripMs)};
 }catch{return fallback('time-request-failed');}
 finally{clearTimeout(timer);}
}
