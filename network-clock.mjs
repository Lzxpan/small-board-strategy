// Nostr requires a timestamp when publishing. It is local transport metadata,
// never a condition for accepting a player or move. No HTTP/UTC service is used.
export async function createNetworkClock({monotonic=()=>performance.now(),wall=()=>Date.now()}={}){
 const start=monotonic(),anchor=wall();
 return{now:()=>anchor+Math.max(0,monotonic()-start),source:'local-monotonic',reason:'clock-synchronization-not-required'};
}
