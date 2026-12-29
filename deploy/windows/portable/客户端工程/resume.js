// Installed only on the local board. Never send seat details to another origin.
(() => {
  if (window !== top || location.origin !== 'http://127.0.0.1:3000') return;
  const names = {
    thiago: '蒂亚戈·H·罗德里格斯', agnes: '艾格尼丝·史密斯', paul: '保罗·蒂尔曼',
    martin: '马丁·费舍尔', pioneer: '拓荒企业家', 'fan-emma': '艾玛·霍普金斯'
  };
  const valid = /^[A-Z0-9]{6}$/;
  async function games(ids, signal) {
    const seats = ids.map(id => ({id, token: localStorage.getItem('nomad:seat:' + id)})).filter(x => x.token);
    if (!seats.length) return [];
    const response = await fetch('/api/games', {
      method: 'POST', mode: 'same-origin', redirect: 'error', signal,
      headers: {'Content-Type':'application/json'}, body: JSON.stringify({seats})
    });
    if (!response.ok) throw Error('unavailable');
    return (await response.json()).games.filter(g => valid.test(g.id) && ids.includes(g.id)
      && g.phase && !['lobby','finished'].includes(g.phase) && !g.ended && Number.isFinite(Date.parse(g.updatedAt)));
  }
  function style() {
    if (document.getElementById('desktop-resume-style')) return;
    const css = document.createElement('style');
    css.id = 'desktop-resume-style';
    css.textContent = [
      '.hero-actions:has(.desktop-resume){display:grid;grid-template-columns:minmax(140px, 0.8fr) minmax(205px,1.2fr);gap:10px;max-width:536px}',
      '.hero-actions:has(.desktop-resume) .launch-button.primary-button{width:100%;min-width:0;padding:10px 13px}',
      '.hero-actions:has(.desktop-resume) .launch-button span{font-size:21px}',
      '.hero-actions .desktop-resume{display:grid;grid-template-columns:1fr auto;text-align:left;gap:3px 4px;align-content:center;min-width:0;min-height:62px;border:1px solid #cca86c;background:#222622ed;color:#ffedca;padding:7px 11px;cursor:pointer;font:inherit;border-radius:0}',
      '.desktop-resume strong{font-size:17px;letter-spacing:1px}.desktop-resume time{font-size:12px;align-self:center;color:#ecd6af}',
      '.desktop-resume small{grid-column:1/-1;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.hero-actions .desktop-resume:hover,.hero-actions .desktop-resume:focus-visible{background:#4a392a;border-color:#ffe0a6}',
      '.hero-actions:has(.desktop-recent){position:relative}.hero-actions:has(.desktop-recent) .desktop-resume{padding-right:43px}',
      '.hero-actions .desktop-recent{position:absolute;right:4px;bottom:6px;height:50px;width:36px;border:0;border-left:1px solid #826943;font-size:20px;background:#302d25;color:#ffe3aa;cursor:pointer}',
      '.desktop-list[open]{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;background:#27251f;color:#ffe6bb;padding:22px;border:1px solid #cca86c;width:min(570px,89vw);max-height:85vh;overflow:auto}',
      '.desktop-list::backdrop{background:#100e0aca}.desktop-list button{color:inherit;font:inherit;background:#3d382f;cursor:pointer;border:1px solid #846944;padding:10px;text-align:left;overflow-wrap:anywhere}.desktop-list button:hover,.desktop-recent:hover{background:#604534}',
      '@media(max-width:950px){.hero-actions:has(.desktop-resume){grid-template-columns:1fr;gap:5px}.hero-actions:has(.desktop-resume) .launch-button.primary-button{min-height:40px;padding:4px 12px}}'
      ,'.dusk-entry .portable-actions:has(.desktop-resume){display:grid;position:absolute;left:4%;bottom:12%;width:min(350px,46vw);grid-template-columns:1fr;z-index:8}.portable-actions:empty{display:none}'
    ].join(' ');
    document.head.append(css);
  }
  const visitKey = 'desktop:visits:1';
  let visits = {}, records={}, entered;
  try {
    const saved=JSON.parse(localStorage.getItem(visitKey));
    if(saved && typeof saved==='object' && !Array.isArray(saved))records=saved;
  } catch {}
  function bindVisits(){
    if(!roomKeys)return;
    const prior=JSON.stringify(records);
    const pin=localStorage.getItem(pinKey);
    visits={};
    for(const [id,item] of Object.entries(records)){
      if(!valid.test(id) || !roomKeys[id])continue;
      // Legacy timestamps have no creation identity unless a matching pin survives.
      const stamp=item?.key===roomKeys[id]?item.at:(pin===roomKeys[id]?item:null);
      if(Number.isFinite(stamp)&&stamp>0)visits[id]=stamp;
    }
    const ordered=Object.keys(visits).sort((a,b)=>visits[b]-visits[a]).slice(0,200);
    records=Object.fromEntries(ordered.map(id=>[id,{at:visits[id],key:roomKeys[id]}]));
    try{if(JSON.stringify(records)!==prior)localStorage.setItem(visitKey,JSON.stringify(records));}catch{}
  }
  function rememberVisit() {
    const id = /^\/room\/([A-Z0-9]{6})$/i.exec(location.pathname)?.[1].toUpperCase();
    if (!id) { entered = null; return; }
    if (id === entered || !document.querySelector('span.connection.online')) return;
    try {
      if (!localStorage.getItem('nomad:seat:' + id)) return;
      if(!roomKeys?.[id])return;
      entered = id;
      records[id]={at:Date.now(),key:roomKeys[id]};
      localStorage.setItem(visitKey,JSON.stringify(records));
      bindVisits();
    } catch {}
  }
  function recent(a,b) {
    return (visits[b.id] || 0) - (visits[a.id] || 0) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  }
  const pinKey='desktop:pin:1';
  let roomKeys=null, active, job, notes={}, menu, privacy=window.desktopPrivacy || 0;
  window.desktopSetPrivacy = mode => {
    if (mode===privacy) return;
    privacy=mode;
    if (active) refresh(active);
  };
  window.desktopNotes = (values,keys,roles) => {
    if(roles)for(const [id,name] of Object.entries(roles))if(typeof name==='string' && name)names[id]=name;
    notes=values;
    if(menu?.open) menu.renderNotes?.();
    if (!keys) return;
    const changed=JSON.stringify(roomKeys)!==JSON.stringify(keys);
    roomKeys=keys;
    bindVisits();rememberVisit();
    if(changed && active?.isConnected && privacy!==2 && !menu?.open) refresh(active);
  };
  const extraKey='desktop:pins:2';
  function pins(){
    const first=localStorage.getItem(pinKey)||'';
    let extra=[];
    try {extra=JSON.parse(localStorage.getItem(extraKey)||'[]');}catch{}
    return [...new Set([first,...(Array.isArray(extra)?extra:[])])]
      .filter(k=>typeof k==='string'&&valid.test(k.slice(0,6))).slice(0,5);
  }
  function savePins(keys){
    const old=localStorage.getItem(extraKey);
    const rest=JSON.stringify(keys.slice(1));
    if(rest!==(old||'[]'))localStorage.setItem(extraKey,rest);
    try {
      localStorage.setItem(pinKey,keys[0]||'');
    } catch(e){
      if(rest!==(old||'[]'))localStorage.setItem(extraKey,old||'[]');
      throw e;
    }
  }
  function role(game) {
    return game.entrepreneur ? (Object.hasOwn(names,game.entrepreneur) ? names[game.entrepreneur] : '自定义企业家')
      : (game.expert ? '待选企业家' : '普通席位');
  }
  let sequence=0;
  const checks=new Map();
  window.desktopChecked=(n,ok)=>checks.get(n)?.(ok);
  function matches(game){
    const key=game.key;
    if(!key || roomKeys?.[game.id]!==key)return Promise.resolve(false);
    return new Promise(resolve=>{
      const n=++sequence;
      const timer=setTimeout(()=>window.desktopChecked(n,false),6000);
      checks.set(n,ok=>{clearTimeout(timer);checks.delete(n);resolve(ok && roomKeys?.[game.id]===key);});
      try { location.assign('/__desktop/check/'+key+'/'+n); }
      catch { window.desktopChecked(n,false); }
    });
  }
  function showRecent(list, row, pinned) {
    if (menu) menu.remove();
    const dialog = menu = document.createElement('dialog');
    dialog.className='desktop-list';
    const heading=document.createElement('strong');
    heading.textContent='最近对局';
    const close=document.createElement('button');
    close.textContent='关闭';
    close.onclick=()=>dialog.close();
    dialog.append(heading,close);
    const labels=[];
    dialog.renderNotes=()=>labels.forEach(fn=>fn());
    for (const game of list) {
      const play=document.createElement('button'), pin=document.createElement('button');
      const stamp=new Date(visits[game.id] || game.updatedAt);
      play.style.whiteSpace='pre-line';
      play.style.lineHeight='1.65';
      labels.push(()=>{play.textContent=game.id+'  ·  第 '+(game.round ?? 1)+' / '+(game.rounds ?? 8)+' 回合  ·  '+role(game)
        +'\n'+(visits[game.id]?'本人进入 ':'最后更新 ')+stamp.toLocaleString('zh-CN',{hour12:false})
        +'  ·  '+(notes[game.id] || '无备注');});
      labels.at(-1)();
      play.onclick=async()=>{
        play.disabled=true;
        try {
          const current = await games([game.id],AbortSignal.timeout(5000));
          if (!await matches(game)){heading.textContent='原对局已变化或无法核验，请重新加载';play.disabled=false;return;}
          if (!dialog.isConnected || !row.closest('[data-scene="hero"]')) return;
          dialog.close();
          if(!current.length) return refresh(row);
          enter(game.id);
        } catch { play.disabled=false; heading.textContent='无法核对席位，请重试'; }
      };
      const order=pins(), index=order.indexOf(game.key);
      pin.textContent=index>=0?'取消固定':'固定';
      pin.onclick=async()=>{
        if(pin.disabled)return;
        pin.disabled=true;
        try {
          if(!await matches(game)||!dialog.isConnected){heading.textContent='对局已变化或无法核验，请重试';return;}
          const current=pins();
          if(!current.includes(game.key)&&current.length>=5){heading.textContent='最多固定 5 局，请先取消一局';return;}
          savePins(current.includes(game.key)?current.filter(k=>k!==game.key):[...current,game.key]);
          dialog.close();
          refresh(row);
        } catch { heading.textContent='保存失败，请重试'; }
        finally { pin.disabled=false; }
      };
      const actions=document.createElement('div'), edit=document.createElement('button');
      edit.textContent='备注';
      actions.style.display='grid';actions.style.gap='4px';
      edit.onclick=()=>{
        const key=game.key;
        if(!key||key!==roomKeys?.[game.id]){heading.textContent='暂时无法核对房间，请稍后重试';return;}
        location.assign('/__desktop/note/'+key);
      };
      actions.append(pin,edit);
      if(index>=0){
        actions.style.gridTemplateColumns='auto auto';
        play.style.borderLeft='3px solid #dca652';
        const move=(text,target)=>{
          const b=document.createElement('button');b.textContent=text;
          b.disabled=target===index || target<0 || target>=order.length;
          b.onclick=async()=>{
            try {
              if(!await matches(game)||!dialog.isConnected||pins().join()!==order.join()){heading.textContent='对局已变化，请重新打开';return;}
              const next=order.slice();next.splice(index,1);next.splice(target,0,game.key);
              savePins(next);dialog.close();refresh(row);
            }catch{heading.textContent='保存失败，请重试';}
          };
          actions.append(b);
        };
        move(index?'设为默认':'默认局',0);move('上移',index-1);move('下移',index+1);
      }
      dialog.append(play,actions);
    }
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  function enter(id) {
    history.pushState({}, '', '/room/'+id);
    dispatchEvent(new PopStateEvent('popstate'));
  }
  let retryTimer, failedRow, retries=0, identityTimer;
  function retryLookup(row) {
    if(!row?.isConnected || row!==active || privacy===2) return;
    const b=document.createElement('button');
    b.type='button'; b.className='desktop-resume';
    b.textContent=privacy===1?'重试':'续局查询失败 · 点击重试';
    b.onclick=()=>{retries=0;refresh(row);};
    style(); row.append(b);
    failedRow=row;
    if(retries<2) retryTimer=setTimeout(()=>refresh(row),[3500,10000][retries++]);
  }
  window.addEventListener?.('online',()=>{if(failedRow?.isConnected){retries=0;refresh(failedRow);}});
  async function refresh(row) {
    clearTimeout(identityTimer);
    clearTimeout(retryTimer);failedRow=null;
    if(row!==active)retries=0;
    if (job) job.abort();
    active = row;
    menu?.remove();
    document.querySelector('.desktop-recent')?.remove();
    document.querySelector('.desktop-resume')?.remove();
    if (!row || privacy===2) return;
    const controller = job = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const ids = [];
      for (let i = 0; i < localStorage.length; i++) {
        const m = /^nomad:seat:([A-Z0-9]{6})$/.exec(localStorage.key(i));
        if (m) ids.push(m[1]);
      }
      const pending=(pins()[0]||'').slice(0,6);
      if(!roomKeys && valid.test(pending)){
        const b=document.createElement('button');
        b.className='desktop-resume';b.type='button';b.disabled=true;
        b.textContent=privacy===1?'正在核对…':'正在核对固定局…';
        style();row.append(b);
        identityTimer=setTimeout(()=>{
          if(job!==controller || !row.isConnected)return;
          b.disabled=false;b.textContent='核对失败 · 点击重试';
          b.onclick=()=>location.reload();
        },6000);
        return;
      }
      const original=pins();
      let fixed=roomKeys ? original.map(k=>[k.slice(0,6),k]).filter(([id,k])=>ids.includes(id)&&roomKeys[id]&&(k===id||roomKeys[id]===k)).map(([id])=>id) : [];
      let pinned=fixed[0];
      const rank=id=>fixed.includes(id)?fixed.indexOf(id):9;
      ids.sort((a,b)=>rank(a)-rank(b)||(visits[b]||0)-(visits[a]||0));
      const options = []; let failed=false, pinFailed=false, latestMissing=0;
      for (let i = 0; i < ids.length && !controller.signal.aborted; i += 20) {
        const batch=ids.slice(i,i+20);
        try {
          const result=await games(batch,AbortSignal.any([controller.signal,AbortSignal.timeout(2200)]));
          if(job!==controller)return;
          if(controller.signal.aborted) throw Error("timeout");
          fixed=fixed.filter(id=>!batch.includes(id)||result.some(g=>g.id===id));
          pinned=fixed[0];
          options.push(...result.map(g=>({...g,key:roomKeys?.[g.id]})));
          // Unvisited rooms cannot outrank three confirmed visits.
          if(options.filter(g=>visits[g.id]).length>=3 && !visits[ids[i+20]]) break;
        } catch { if(job!==controller) return;
          failed=true;
          latestMissing=Math.max(latestMissing,...batch.map(id=>visits[id]||0));
          if(batch.includes(pinned)) pinFailed=true; }
      }
      if(job!==controller)return;
      const keep=fixed.map(id=>roomKeys[id]);
      if(roomKeys && keep.join()!==original.join() && pins().join()===original.join())savePins(keep);
      options.sort(recent);
      const last = options.find(x=>x.id===pinned) || options[0];
      if(job===controller && !pinFailed && !last && (failed || controller.signal.aborted))return retryLookup(row);
      // A failed batch can outrank the visible result.
      const uncertain=failed && last && last.id!==pinned && latestMissing>=(visits[last.id]||0);
      if ((pinFailed || uncertain) && job===controller && row.isConnected && privacy!==2) {
        retryLookup(row);
        const retry=document.querySelector('.desktop-resume');
        if(!privacy) {
          retry.textContent=pinFailed?'固定局待核对 · 重试':'上局待核对 · 重试';
          if(options.length) {
            const other=document.createElement('button');
            other.className='desktop-recent';
            other.textContent='▾';other.title='其他可继续的对局';other.setAttribute?.('aria-label',other.title);
            other.onclick=()=>{clearTimeout(retryTimer);failedRow=null;showRecent(options.slice(0,3),row,pinned);};
            row.append(other);
          }
        }
        return;
      }
      retries=0;
      if (!last || !row.isConnected || job!==controller || privacy===2) return;
      style();
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'desktop-resume';
      const label = document.createElement('strong'), when = document.createElement('time'), details = document.createElement('small');
      label.textContent = last.id===pinned?'继续固定局':'继续上局';
      const date = new Date(visits[last.id] || last.updatedAt);
      const pad = n => String(n).padStart(2, '0');
      when.textContent = pad(date.getMonth()+1)+'/'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());
      const who = role(last);
      details.textContent = '第 '+(last.round ?? 1)+' / '+(last.rounds ?? 8)+' 回合 · '+who;
      button.title = '房间 '+last.id+' · '+details.textContent+(visits[last.id] ? ' · 本人进入 ' : ' · 最后更新 ')+date.toLocaleString('zh-CN');
      if(privacy===1) {
        button.title=label.textContent='继续上局';
        button.append(label);
      } else button.append(label,when,details);
      button.onclick = async () => {
        button.disabled = true;
        try {
          const current = await games([last.id], AbortSignal.timeout(5000));
          if (current.length && !await matches(last)){if(button.isConnected)refresh(row);return;}
          if (!button.isConnected || !row.closest('[data-scene="hero"]')) return;
          if (!current.length) { await refresh(row); return; }
          enter(last.id);
        } catch {
          label.textContent = '重试';
          details.textContent = '暂时无法核对席位，请重试';
          button.disabled = false;
        }
      };
      row.append(button);
      if (!privacy) {
        const more=document.createElement('button');
        more.className='desktop-recent';
        more.textContent='▾';
        more.title='最近对局与固定';
        more.onclick=()=>showRecent([...new Set([...options.filter(g=>fixed.includes(g.id)).sort((a,b)=>rank(a.id)-rank(b.id)),...options.slice(0,3)])],row,pinned);
        row.append(more);
      }
    } catch { if(job===controller)retryLookup(row); }
    finally { clearTimeout(timeout); }
  }
  function sync() {
    rememberVisit();
    if (!active && location.pathname !== '/') return;
    if (active?.isConnected && active.closest('[data-scene="hero"]')) return;
    const scene = '.departure-entry[data-scene="hero"]';
    let row = document.querySelector(scene + ' .hero-actions');
    if (!row) {
      const menu = document.querySelector(scene + ' .dusk-menu');
      if (menu) {
        row = document.createElement('div');
        row.className = 'hero-actions portable-actions';
        menu.after(row);
      }
    }
    if (active !== row) refresh(row);
  }
  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(sync).observe(document.getElementById('root') || document.body,
      {childList:true, subtree:true, attributes:true, attributeFilter:['data-scene','class']});
    sync();
  }, {once:true});
})();
