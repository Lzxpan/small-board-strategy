// Shared by the game and the credential Worker. This module contains no secrets.
export function validateIceServers(value) {
  if (!Array.isArray(value) || !value.length || value.length > 16) throw new Error('中繼服務未提供有效的連線設定。');
  let hasTurn = false;
  const servers = value.map(server => {
    const urls = typeof server?.urls === 'string' ? [server.urls] : server?.urls;
    if (!Array.isArray(urls) || !urls.length || urls.length > 16
      || urls.some(url => typeof url !== 'string' || !/^(stun|stuns|turn|turns):[^\s]+$/i.test(url))) {
      throw new Error('中繼服務提供的連線位址無效。');
    }
    const turn = urls.some(url => /^turns?:/i.test(url));
    if (turn && (typeof server.username !== 'string' || !server.username
      || typeof server.credential !== 'string' || !server.credential)) throw new Error('中繼服務缺少短效憑證。');
    hasTurn ||= turn;
    return { urls: [...urls], ...(turn ? { username: server.username, credential: server.credential } : {}) };
  });
  if (!hasTurn) throw new Error('連線設定只有 STUN，缺少可轉送資料的 TURN 中繼。');
  return servers;
}

export function createTurnProvider(config = {}, { fetcher = fetch, verify, now = Date.now } = {}) {
  let cached = null;
  let pending = null;
  return {
    async getOptions() {
      if (config.transport === 'relay') return { relayUrls: config.relayUrls };
      if (config.publicTestIceServers?.length) {
        return { rtcConfig: { iceServers: validateIceServers(config.publicTestIceServers) } };
      }
      // Unconfigured installations retain direct connections; errors explain the missing relay.
      if (!config.turnCredentialsUrl) return {};
      const endpoint = new URL(config.turnCredentialsUrl);
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        throw new Error('TURN 憑證服務須使用不含帳密與查詢參數的 HTTPS 網址。');
      }
      if (!config.turnstileSiteKey || typeof verify !== 'function') throw new Error('尚未完成連線驗證設定。');
      if (cached && cached.expiresAt - now() > 60000) return structuredClone(cached.options);
      if (!pending) {
        pending = (async () => {
          const token = await verify(config.turnstileSiteKey);
          if (!token) throw new Error('連線驗證已取消。');
          const response = await fetcher(endpoint.href, {
            method: 'POST', credentials: 'omit', cache: 'no-store',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) {
            if (response.status === 429) throw new Error('連線請求過於頻繁，請稍後再試。');
            if (response.status === 403) throw new Error('連線驗證失敗，請重新開啟房間。');
            throw new Error('無法取得中繼憑證，請確認連線服務已設定。');
          }
          const payload = await response.json();
          const iceServers = validateIceServers(payload.iceServers);
          if (!Number.isFinite(payload.ttl) || payload.ttl < 120 || payload.ttl > 86400) throw new Error('中繼憑證有效時間無效。');
          cached = { options: { rtcConfig: { iceServers } }, expiresAt: now() + payload.ttl * 1000 };
        })().finally(() => { pending = null; });
      }
      await pending;
      return structuredClone(cached.options);
    },
  };
}

export async function joinWithTurn({ joinRoom, provider, roomName, options, isCurrent = () => true }) {
  if (!isCurrent()) throw new Error('已取消連線。');
  const rtcOptions = await provider.getOptions();
  if (!isCurrent()) throw new Error('已取消連線。');
  // Each tab is a seat. Trystero's default persistent identity merges same-profile tabs.
  // 'none' stays stable across rooms in this page, and changes after a reload.
  const room = joinRoom({ ...rtcOptions, ...options, identity: 'none' }, roomName);
  try {
    const self = await room.getSelf();
    if (!isCurrent()) throw new Error('已取消連線。');
    return { room, self, describeError: connectionErrorMessage };
  } catch (error) {
    room.leave();
    throw error;
  }
}

export function connectionErrorMessage(error) {
  if (error?.code === 'room-version-mismatch') return '對手使用舊版房間連線，請雙方重新載入v0.1.13後重新配對。';
  if (error?.code === 'relay-unavailable') return '中繼尚未連上，正在重試，暫不需操作；可取消返回大廳。';
  if (error?.code === 'relay-rejected') return '中繼暫忙，正在重試，暫不需操作；可取消返回大廳。';
  if (error?.code === 'relay-subscription-closed') return '中繼接收訂閱已中斷，正在重新訂閱，暫不需操作；可取消返回大廳。';
  if (error?.code === 'delivery-timeout') return '資料中繼未收到對手確認，本手仍保留。請重新載入本分頁恢復連線。';
  if (error?.code === 'handler-failed') return '收到的對局訊息處理失敗；請保留本分頁並重新連線。';
  if (error?.code === 'peer-connect-failed') {
    return error.turnConfigured
      ? '已找到對手，但資料連線失敗。請確認 TURN 中繼可用，並讓雙方重新連線。'
      : '已找到對手，但無法建立直連；網站尚未設定 TURN 中繼，部分網路無法互連。';
  }
  if (error?.code === 'decrypt-failed') return '房間驗證失敗，請確認雙方使用同一邀請碼。';
  return '配對或連線服務發生錯誤，請稍後重試。';
}

// records contains only peers with a live room proof. Their expiry is measured
// locally by the room adapter; remote wall-clock timestamps are not comparable.
export function planQuickMatch(records, selfId, version) {
  const active = Object.entries(records).filter(([, value]) => value?.rulesVersion === version
    && ['waiting', 'pairing', 'matched'].includes(value.status));
  const byId = new Map(active);
  const own = byId.get(selfId);
  if (!own || own.status === 'matched') return { kind: 'wait' };
  if (own.status === 'pairing' && own.partnerId) {
    const partner = byId.get(own.partnerId);
    if (!partner || (partner.partnerId && partner.partnerId !== selfId)) return { kind: 'reset' };
    if (['pairing', 'matched'].includes(partner.status) && partner.partnerId === selfId) {
      return { kind: 'connect', partnerId: own.partnerId, host: selfId < own.partnerId };
    }
    return { kind: 'wait' };
  }
  const compare = (a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  const proposals = active.filter(([, value]) => value.status === 'pairing' && value.partnerId === selfId).sort(compare);
  if (proposals.length) return { kind: 'propose', partnerId: proposals[0][0] };
  const pair = active.filter(([, value]) => value.status === 'waiting').sort(compare).slice(0, 2);
  if (pair.length !== 2 || !pair.some(([id]) => id === selfId)) return { kind: 'wait' };
  return { kind: 'propose', partnerId: pair.find(([id]) => id !== selfId)[0] };
}

// Host state is remote input even after authenticated decryption. Numeric fields
// used by board templates must never accept arbitrary HTML or unbounded values.
export function validPublicState(state, config) {
  if (!config?.units || !Number.isInteger(config.boardSize) || !Number.isInteger(config.roundLimit)) return false;
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const side = value => ['white', 'black'].includes(value);
  const move = value => value && ['deploy', 'withdraw', 'skip'].includes(value.kind)
    && (value.kind !== 'deploy' || (integer(value.x, 0, config.boardSize - 1) && integer(value.y, 0, config.boardSize - 1) && Object.hasOwn(config.units, value.unitType)));
  const hex = value => typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
  function validWeather(value,round,requireReady=false) {
    if (!config.weatherEnabled) return value==null;
    if (!value || Object.keys(value).some(k=>!['round','status','rolls','proof'].includes(k)) || value.round!==round || !['pending','ready'].includes(value.status)) return false;
    if (value.status==='pending') return !requireReady && value.rolls===null && value.proof===null;
    if (!value.proof || Object.keys(value.proof).some(k=>!['commits','reveals'].includes(k)) || !['commits','reveals'].every(key=>value.proof[key] && Object.keys(value.proof[key]).every(k=>['white','black'].includes(k)) && ['white','black'].every(s=>hex(value.proof[key][s])))) return false;
    return ['white','black'].every(s=>{
      const r=value.rolls?.[s];return r && Object.keys(r).every(k=>['id','faces','total','modifier'].includes(k)) && r.id===`${state.gameId}:r${round}:${s}` && Array.isArray(r.faces) && r.faces.length===2
        && r.faces.every(f=>integer(f,1,6)) && r.total===r.faces[0]+r.faces[1] && r.modifier===config.dice?.modifiers[r.total];
    });
  }
  if (!state || Object.hasOwn(state,"campaign") || state.rulesVersion !== config.networkVersion || state.profile !== config.profileId || state.matchMode !== 'online'
    || typeof state.gameId !== 'string' || !state.gameId || state.gameId.length > 128
    || !integer(state.round, 1, config.roundLimit) || !integer(state.revision, 0, 100000)
    || !integer(state.nextId, 1, 10000) || !Array.isArray(state.actionIds) || state.actionIds.length > 128
    || state.actionIds.some(id => typeof id !== 'string' || id.length > 128)
    || !integer(state.morale?.white, 0, config.maxMorale) || !integer(state.morale?.black, 0, config.maxMorale)
    || !Array.isArray(state.units) || state.units.length > 64
    || !Array.isArray(state.order) || state.order.length !== 2 || !state.order.every(side) || state.order[0] === state.order[1]
    || !side(state.first) || !integer(state.turnIndex, 0, 2)
    || !['turn', 'reveal', 'done'].includes(state.phase) || typeof state.done !== 'boolean'
    || !Array.isArray(state.log) || state.log.length > 100 || state.log.some(line => typeof line !== 'string' || line.length > 2000)) return false;
  if (!validWeather(state.weather,state.round,state.done || state.phase==='reveal' || state.turnIndex>0)) return false;
  if (config.weatherEnabled && state.weather.status==='pending' && (state.confirmations?.white || state.confirmations?.black)) return false;
  if (state.units.some(unit => {
    const type = config.units[unit.type];
    if (!type || !integer(unit.id, 1, 10000) || !side(unit.owner) || !integer(unit.level, 0, (type.levels?.length || 1) - 1)) return true;
    const stats = type.levels ? type.levels[unit.level] : type;
    if(Object.hasOwn(unit,'trained')||config.shape&&['pressureScored','linkScored'].some(k=>typeof unit[k]!=='boolean'))return true;
    const extra=unit.owner==='white'&&config.soloTraining?.includes(unit.type)?1:0;
    return !integer(unit.hp, 0, stats.maxHp+extra) || typeof unit.alive !== 'boolean' || typeof unit.inReserve !== 'boolean'
      || (unit.inReserve ? unit.x !== -1 || unit.y !== -1 : !integer(unit.x, 0, config.boardSize - 1) || !integer(unit.y, 0, config.boardSize - 1));
  })) return false;
  const ids = new Set(state.units.map(unit => unit.id));
  if (ids.size !== state.units.length) return false;
  const occupied=state.units.filter(u=>u.alive&&!u.inReserve).map(u=>`${u.x},${u.y}`);
  if(new Set(occupied).size!==occupied.length)return false;
  const reviewBoard=value=>Array.isArray(value)&&value.length<=51&&value.every(t=>Array.isArray(t)&&t.length===8&&integer(t[0],1,10000)&&integer(t[1],0,1)&&integer(t[2],0,2)&&integer(t[5],1,100)&&integer(t[6],1,100)&&t[5]<=t[6]&&integer(t[7],0,1)&&(t[7]?t[2]===0&&t[3]===-1&&t[4]===-1:integer(t[3],0,6)&&integer(t[4],0,6)))&&new Set(value.map(t=>t[0])).size===value.length;
  if(state.roundStart!=null&&!reviewBoard(state.roundStart))return false;
  function validSettlement(settlement) {
    if (!settlement) return false;
    const coord = value => typeof value === 'string' && /^[A-G][1-7]$/.test(value);
    if (!integer(settlement.round,1,config.roundLimit) || settlement.profile !== config.profileId
      || !Array.isArray(settlement.skills) || settlement.skills.length>2
      || !Array.isArray(settlement.deaths) || settlement.deaths.length>49
      || !Array.isArray(settlement.promotions) || settlement.promotions.length>2
      || !Array.isArray(settlement.surrounds) || settlement.surrounds.length>49) return false;
    if (!validWeather(settlement.weather,settlement.round,true)) return false;
    const v=settlement.visual;
    if(v!=null&&(!v||Object.keys(v).some(k=>!['before','attacks','reserve'].includes(k))||(v.before!=null&&!reviewBoard(v.before))||!reviewBoard(v.reserve)||v.reserve.some(t=>!t[7])||(v.attacks!=null&&(!Array.isArray(v.attacks)||v.attacks.length>196||v.attacks.some(t=>!Array.isArray(t)||t.length!==4||!ids.has(t[0])||!ids.has(t[1])||!integer(t[2],0,100)||!integer(t[3],0,1))))))return false;
    for (const player of ['white','black']) {
      const ledger=settlement.morale?.[player];
      if(config.shape){
        const keys=['pressure','link','rescue','surround'];
        if(keys.some(k=>!integer(ledger?.[k],0,config.surroundMoraleCap))||
           keys.reduce((n,k)=>n+ledger[k],0)>config.surroundMoraleCap)return false;
        for(const k of keys)if(ledger[k]!==settlement.surrounds.filter(r=>r?.side===player&&r.kind===k).reduce((n,r)=>n+r.award,0))return false;
      }
      if (!ledger || ['start','withdrawal','skill','battle','surround','kills','losses','net','unclamped','final'].some(key=>!integer(ledger[key],-1000,1000))) return false;
    }
    if (settlement.skills.some(item=>!item||(!config.soloTraining&&Object.hasOwn(item,'art'))||!side(item.side) || !['charge','guard','heal','unknown'].includes(item.skill)
      || !['activated','cancelled'].includes(item.status) || !integer(item.cost,0,100)
      || (item.actor != null && !coord(item.actor)) || (item.target != null && !coord(item.target))
      || (item.reason != null && (typeof item.reason!=='string' || item.reason.length>200))
      || ['amount','before','after'].some(key=>item[key]!=null && !integer(item[key],0,100)))) return false;
    if (settlement.deaths.some(item=>!side(item.owner)||!coord(item.coord)||!Object.hasOwn(config.units,item.type))) return false;
    if (settlement.promotions.some(item=>!side(item.owner)||!coord(item.coord)||['level','hp','oldMax','maxHp','oldHeal','heal','experience'].some(key=>!integer(item[key],0,100)))) return false;
    if (settlement.surrounds.some(item=>!item||config.shape&&!['pressure','link','rescue','surround'].includes(item.kind)||!side(item.side)||!coord(item.coord)||!integer(item.id,1,10000)||!integer(item.award,0,100)||typeof item.reason!=='string'||item.reason.length>200)) return false;
    if (!settlement.moves || ['white','black'].some(player=>!move(settlement.moves[player]))) return false;
    if (!Array.isArray(settlement.hp) || settlement.hp.length>49 || settlement.hp.some(item=>!ids.has(item.id)||!integer(item.id,1,10000)||!side(item.owner)||!coord(item.coord)||!Object.hasOwn(config.units,item.type)||['before','healed','after'].some(key=>!integer(item[key],0,100))
      || (Object.hasOwn(item,'damage') && (!integer(item.damage,1,100)||item.after!==0||item.damage<=item.healed)))) return false;
    return true;
  }
  if (state.lastSettlement != null && !validSettlement(state.lastSettlement)) return false;
  if (config.shape?.repeat!=null) {
    const anchor=state.linkAnchor;
    if(!anchor || Object.keys(anchor).length!==2) return false;
    for(const player of ['white','black']){
      const paid=state.lastSettlement?.surrounds.filter(row=>row.side===player && row.kind==='link' && row.award>0) || [];
      if(paid.length>1 || anchor[player] !== (paid[0]?.id??null)) return false;
      if(paid.length && (!state.units.some(u=>u.id===anchor[player] && u.owner===player && u.linkScored)
          || state.lastSettlement.round!==state.round-(state.done?0:1)))return false;
    }
  }
  if (!Array.isArray(state.roundHistory) || state.roundHistory.length>config.roundLimit || state.roundHistory.some(item=>!validSettlement(item)||item.round>state.round)
    || new Set(state.roundHistory.map(item=>item.round)).size!==state.roundHistory.length) return false;
  return ['white', 'black'].every(player => {
    const item = state.confirmations?.[player];
    return Array.isArray(state.reserve?.[player]) && state.reserve[player].length <= 64
      && state.reserve[player].every(id => integer(id, 1, 10000)) && typeof state.generalUsed?.[player] === 'boolean'
      && (item == null || (typeof item.actionId === 'string' && typeof item.commitment === 'string' && move(item.move)));
  });
}
