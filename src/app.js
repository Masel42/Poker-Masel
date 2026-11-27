'use strict';
(function(){
  const C=PokerCore,$=id=>document.getElementById(id);
  const stages=['Префлоп','Флоп','Тёрн','Ривер'],boardSizes=[0,3,4,5];
  // Keep the old storage key so upgrading does not erase saved v0.3 hands.
  const STORE='poker-masel-history-v03';
  let cards=Array(7).fill(null),villain=[null,null],stage=1,opponents=1;
  const newRange=()=>({mode:'random',custom:new Set(C.PRESETS.balanced)});
  let playerRanges=Array.from({length:9},newRange),activeOpponent=0,selected=null;
  const activeCfg=()=>playerRanges[activeOpponent];
  const playerRange=i=>playerRanges[i].mode==='custom'?playerRanges[i].custom:C.PRESETS[playerRanges[i].mode];
  const rangeSettings=()=>Array.from({length:opponents},(_,i)=>playerRange(i));
  let running=false,cancelled=false,runNumber=0,lastEquity=null,history=[];
  let workerThread=null,cancelWorkerNow=null,undoStack=[];
  let snapKey=null,equitySnaps=[]; // per-hand equity observations, no estimates for missing streets
  const fmt=v=>(100*v).toFixed(1)+'%';
  const chips=v=>v.toLocaleString('ru-RU',{maximumFractionDigits:2});
  const signedChips=v=>(v>0?'+':'')+chips(v);
  const currentKey=()=>JSON.stringify([cards.slice(0,2),villain,opponents,...playerRanges.slice(0,opponents).map(r=>[r.mode,r.mode==='custom'?[...r.custom].sort():null])]);
  const setText=(id,value)=>{$(id).textContent=value};
  const getRange=()=>playerRange(activeOpponent);
  const fixedOpponent=()=>villain.every(x=>x!==null)?villain.slice():null;
  const partialVillain=()=>villain.filter(x=>x!==null).length===1;
  const needsRange=i=>i>0||!fixedOpponent();
  const getSlot=i=>i<7?cards[i]:villain[i-7];
  const setSlot=(i,c)=>{if(i<7)cards[i]=c;else villain[i-7]=c};
  const usedCards=()=>[...cards.slice(0,2+boardSizes[stage]),...villain].filter(x=>x!==null);
  const getKnown=()=>{const inds=[0,1,...Array.from({length:boardSizes[stage]},(_,i)=>i+2)];return inds.every(i=>cards[i]!==null)?inds.map(i=>cards[i]):null};
  const visibleSlots=()=>[0,1,...Array.from({length:boardSizes[stage]},(_,i)=>i+2),7,8];
  function nextEmpty(from){const ids=visibleSlots(),idx=ids.indexOf(from);return [...ids.slice(idx+1),...ids.slice(0,idx)].find(i=>getSlot(i)===null)??from}
  // Undo records the current hand and opponent settings before a user edit.
  function snapshot(){return {
    cards:cards.slice(),villain:villain.slice(),stage,opponents,activeOpponent,
    playerRanges:playerRanges.map(p=>({mode:p.mode,custom:[...p.custom]})),
    iterations:$('iterations').value,pot:$('pot').value,call:$('call').value,
    handName:$('handName').value,handNotes:$('handNotes').value
  }}
  function checkpoint(){
    if(running)return;
    undoStack.push(snapshot());if(undoStack.length>35)undoStack.shift();
    $('undo').disabled=false;
  }
  function undo(){
    if(running||!undoStack.length)return;
    const prev=undoStack.pop();cards=prev.cards.slice();villain=prev.villain.slice();
    stage=prev.stage;opponents=prev.opponents;activeOpponent=prev.activeOpponent;
    playerRanges=prev.playerRanges.map(p=>({mode:p.mode,custom:new Set(p.custom)}));
    $('iterations').value=prev.iterations;$('pot').value=prev.pot;$('call').value=prev.call;
    $('handName').value=prev.handName;$('handNotes').value=prev.handNotes;
    closePicker();changed();render();renderRange();updatePot();
    $('undo').disabled=!undoStack.length;
    setText('quickStatus','Последнее изменение раздачи отменено.');
  }
  function closePicker(){selected=null;$('picker').classList.add('hidden')}
  function changed(){runNumber++;lastEquity=null;resetView();renderTimeline()}
  function render(){
    $('stages').replaceChildren(...stages.map((name,i)=>{
      const b=document.createElement('button');b.textContent=name;b.className=i===stage?'active':'';
      b.setAttribute('aria-pressed',i===stage?'true':'false');
      b.onclick=()=>{if(running||stage===i)return;checkpoint();stage=i;for(let j=2+boardSizes[stage];j<7;j++)cards[j]=null;closePicker();changed();render()};return b
    }));
    setText('opponents',opponents);
    $('minus').disabled=running||opponents<=1;$('plus').disabled=running||opponents>=9;
    function makeCard(i,hidden=false){
      const c=getSlot(i),b=document.createElement('button');b.type='button';
      b.className='playing '+(hidden?'closed':c===null?'empty':C.isRed(c)?'red':'')+(selected===i?' selected':'');
      b.disabled=running||hidden;
      const type=i<2?'Ваша карта ':i<7?'Общая карта ':'Карта соперника ';
      const number=i<2?i+1:i<7?i-1:i-6;
      b.setAttribute('aria-label',hidden?'Ещё не открыта':type+number+': '+(c===null?'выбрать':C.label(c)));
      b.innerHTML=hidden?'✦':c===null?'+':C.label(c).replace(/([♠♥♦♣])/,'<small>$1</small>');
      b.onclick=()=>openPicker(i);return b;
    }
    $('hole').replaceChildren(makeCard(0),makeCard(1));
    $('board').replaceChildren(...[2,3,4,5,6].map((i,j)=>makeCard(i,j>=boardSizes[stage])));
    $('villain').replaceChildren(makeCard(7),makeCard(8));
    const known=getKnown(),ready=Boolean(known)&&!partialVillain()&&Array.from({length:opponents},(_,i)=>!needsRange(i)||playerRange(i).size>0).every(Boolean);
    $('run').disabled=running||!ready;$('save').disabled=running||!ready;
    $('clear').disabled=running;$('example').disabled=running;$('clearVillain').disabled=running||!villain.some(c=>c!==null);
    $('rangeMode').disabled=running;$('copyRanges').disabled=running||opponents===1;$('iterations').disabled=running;
    renderOpponentTabs();
    $('current').textContent=known?known.length>=5?C.NAMES[C.evaluate(known)[0]]:C.NAMES[C.partialCategory(known)]:'—';
    updateOuts(known);updateNuts(known);updateRangeMeta();
    if(!running&&partialVillain())setText('status','Укажите обе карты соперника или сбросьте их.');
  }
  function openPicker(i){
    if(running)return;
    selected=i;
    const panel=$('picker');panel.replaceChildren();panel.classList.remove('hidden');
    const head=document.createElement('div');head.className='pickerhead';
    const col=document.createElement('div'),title=document.createElement('h3');
    const name=i<2?'Ваша карта '+(i+1):i<7?'Общая карта '+(i-1):'Карта соперника '+(i-6);
    title.textContent='Выбрать: '+name;
    const sub=document.createElement('p');sub.className='picker-subtitle';sub.textContent='Окно останется открытым после выбора карты.';
    col.append(title,sub);
    const close=document.createElement('button');close.className='button';close.textContent='Закрыть';
    close.onclick=()=>{closePicker();render()};head.append(col,close);panel.append(head);
    const used=new Set(usedCards().filter(c=>c!==getSlot(i)));
    for(let s=0;s<4;s++){
      const row=document.createElement('div');row.className='suitline';
      for(let r=12;r>=0;r--){
        const id=s*13+r,b=document.createElement('button');b.className='pick'+(C.isRed(id)?' red':'');
        b.innerHTML=(r===8?'10':C.RANKS[r])+'<span>'+C.SYMBOLS[C.SUITS[s]]+'</span>';
        b.disabled=used.has(id);b.setAttribute('aria-label',C.label(id));
        b.onclick=()=>{if(getSlot(i)!==id){checkpoint();setSlot(i,id);changed()}openPicker(nextEmpty(i))};row.append(b)
      }
      panel.append(row)
    }
    const foot=document.createElement('div');foot.className='pickerfoot';
    const clear=document.createElement('button');clear.className='button';clear.textContent='Убрать карту';
    clear.onclick=()=>{if(getSlot(i)!==null){checkpoint();setSlot(i,null);changed()}openPicker(i)};
    const next=document.createElement('button');next.className='button';next.textContent='Пропустить / далее';
    next.onclick=()=>openPicker(nextEmpty(i));foot.append(clear,next);panel.append(foot);render();
  }
  function renderOpponentTabs(){
    const tabs=$('opponentTabs');tabs.replaceChildren();
    for(let i=0;i<opponents;i++){
      const btn=document.createElement('button');btn.type='button';btn.className='opponent-tab'+(activeOpponent===i?' active':'');
      btn.textContent='Игрок '+(i+1);btn.title=i===0&&fixedOpponent()?'Карты известны — диапазон не используется':'Диапазон игрока '+(i+1);
      btn.setAttribute('aria-pressed',activeOpponent===i?'true':'false');btn.disabled=running;
      btn.onclick=()=>{activeOpponent=i;render();renderRange()};tabs.append(btn)
    }
    $('rangeMode').value=activeCfg().mode;
    setText('rangeSubject','Диапазон игрока '+(activeOpponent+1)+(activeOpponent===0&&fixedOpponent()?' · известная рука':' · неизвестная рука'));
    $('rangeIgnored').classList.toggle('hidden',!(activeOpponent===0&&fixedOpponent()));
  }
  function updateRangeMeta(){
    const range=getRange();setText('rangePct',C.rangePct(range).toFixed(1)+'% стартовых сочетаний');
    setText('rangeCount',range.size+' / 169 типов');
    $('rangeEdit').textContent=$('rangePanel').classList.contains('hidden')?'Показать сетку':'Скрыть сетку';
    $('rangeClear').disabled=running||activeCfg().mode!=='custom';$('rangeAll').disabled=running||activeCfg().mode!=='custom';
  }
  function renderRange(){
    const range=getRange(),grid=$('rangeGrid');grid.replaceChildren();
    C.MATRIX.forEach((row,i)=>row.forEach((name,j)=>{
      const b=document.createElement('button');b.textContent=name;
      b.className='range-cell '+(i===j?'pair':i<j?'suited':'offsuit')+(range.has(name)?' active':'');
      b.setAttribute('aria-pressed',range.has(name)?'true':'false');
      b.title=name+(range.has(name)?' · входит в диапазон':' · вне диапазона');b.disabled=running;
      b.onclick=()=>{
        checkpoint();const cfg=activeCfg();if(cfg.mode!=='custom'){cfg.custom=new Set(getRange());cfg.mode='custom';$('rangeMode').value='custom'}
        else cfg.custom=new Set(cfg.custom);
        cfg.custom.has(name)?cfg.custom.delete(name):cfg.custom.add(name);
        changed();render();renderRange();
      };grid.append(b)
    }));updateRangeMeta();
  }
  function updateOuts(known){
    const el=$('outs');setText('outsOther','');
    if(stage!==1&&stage!==2){el.textContent='Ауты доступны на флопе и тёрне.';return}
    if(!known){el.textContent='Выберите все открытые карты.';return}
    const o=C.outs(known.slice(0,2),known.slice(2),fixedOpponent());
    el.textContent=`${o.category.length} из ${o.total} доступных карт (${fmt(o.category.length/o.total)}) повышают категорию вашей комбинации на следующей улице: ${o.category.map(C.label).join('  ')||'нет'}.`;
    setText('outsOther',o.any.length+' из '+o.total+' карт улучшают силу руки с учётом кикеров (не обязательно дают победу).');
  }
  function updateNuts(known){
    if(!known||stage===0){setText('nuts','На флопе и позже покажем, является ли ваша комбинация текущим натсом.');return}
    const n=C.nuts(known.slice(0,2),known.slice(2));
    setText('nuts',n.isNuts?'Текущий натс: среди любых возможных двух карт соперника нет комбинации сильнее вашей.':'Не натс: '+n.higher+' из '+n.total+' возможных рук соперника сильнее вашей на открытых картах.');
  }
  function updatePot(){
    const potInput=$('pot').value.trim(),callInput=$('call').value.trim();
    const p=potInput===''?NaN:Number(potInput),c=callInput===''?NaN:Number(callInput);
    const req=C.requiredEquity(p,c);
    if(req===null){
      for(const id of ['potodds','evCall','edge','maxCall'])setText(id,'—');
      setText('potnote','Укажите корректные неотрицательные суммы банка и колла.');
      $('evScenarios').textContent='Введите корректные суммы.';return;
    }
    setText('potodds',fmt(req));
    if(lastEquity===null){
      for(const id of ['evCall','edge','maxCall'])setText(id,'—');
      setText('potnote','Сравнение появится после расчёта эквити.');
      $('evScenarios').textContent='Рассчитайте шансы, чтобы увидеть EV для разных ставок.';
      return;
    }
    const ev=C.callEV(p,c,lastEquity),edge=lastEquity-req,max=C.breakEvenCall(p,lastEquity);
    setText('evCall',signedChips(ev));
    $('evCall').className=ev>1e-9?'ev-positive':ev< -1e-9?'ev-negative':'ev-neutral';
    setText('edge',(edge>=0?'+':'')+(100*edge).toFixed(1)+' п.п.');
    setText('maxCall',max===Infinity?'Не ограничен в модели':chips(max));
    setText('potnote',ev>1e-9?'При заданных допущениях колл имеет положительное EV относительно фолда.':ev < -1e-9?'При заданных допущениях фолд выгоднее колла по EV.':'По модели колл и фолд имеют примерно одинаковое EV.');
    renderEVScenarios(p,c,lastEquity);
  }
  function renderEVScenarios(p,c,e){
    const box=$('evScenarios');box.replaceChildren();
    const head=document.createElement('div');head.className='ev-head';
    for(const label of ['Колл','Порог','EV колла']){const x=document.createElement('span');x.textContent=label;head.append(x)}box.append(head);
    const cases=[{label:'¼ банка',v:p*.25},{label:'½ банка',v:p*.5},{label:'1 банк',v:p},{label:'2 банка',v:2*p},{label:'Текущий',v:c,current:true}];
    // Fixed zero bank: keep only current call row.
    for(const x of (p===0?cases.slice(-1):cases)){
      const req=C.requiredEquity(p,x.v),ev=C.callEV(p,x.v,e);
      const row=document.createElement('div');row.className='ev-row'+(x.current?' current':'');
      const a=document.createElement('span');a.textContent=x.label+' · '+chips(x.v);
      const b=document.createElement('span');b.textContent=req===null?'—':fmt(req);
      const d=document.createElement('span');d.className=ev>1e-9?'ev-positive':ev < -1e-9?'ev-negative':'ev-neutral';d.textContent=ev===null?'—':signedChips(ev);
      row.append(a,b,d);box.append(row);
    }
  }
  function saveEquitySnapshot(opts,equity,exact,ci){
    const key=currentKey();if(snapKey!==key){snapKey=key;equitySnaps=[]}
    equitySnaps=equitySnaps.filter(x=>x.stage!==stage);
    equitySnaps.push({stage,board:opts.board.slice(),equity,exact,ci});
    renderTimeline();
  }
  function renderTimeline(){
    const plot=$('trailPlot'),values=$('trailValues');if(!plot||!values)return;
    const known=getKnown(),key=currentKey();
    const existing=known&&key===snapKey?equitySnaps.filter(item=>item.stage<=stage&&item.board.every((c,i)=>c===known[i+2])):[];
    const valuesByStage=stages.map((_,i)=>existing.find(x=>x.stage===i)||null);
    values.replaceChildren();
    for(let i=0;i<4;i++){
      const item=valuesByStage[i],card=document.createElement('div');card.className='trail-stage'+(item?'':' empty');
      const a=document.createElement('span');a.textContent=stages[i];const b=document.createElement('b');b.textContent=item?fmt(item.equity):'—';
      card.append(a,b);values.append(card);
    }
    setText('trailMeta',existing.length?`Рассчитано этапов: ${existing.length} из 4 · точки показывают эквити против текущих оппонентов.`:'Рассчитайте шансы по мере открытия карт, чтобы заполнить график.');
    const W=620,H=220,L=42,R=14,T=16,B=34;
    const x=i=>L+(W-L-R)*i/3,y=v=>T+(H-T-B)*(1-v);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','Эквити в процентах по четырём этапам Texas Hold’em');
    const node=(tag,attrs,textContent)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(textContent!==undefined)e.textContent=textContent;svg.append(e);return e};
    for(const level of [0,.25,.5,.75,1]){
      node('line',{x1:L,y1:y(level),x2:W-R,y2:y(level),stroke:'#315242','stroke-dasharray':'3 5'});
      node('text',{x:L-7,y:y(level)+4,'text-anchor':'end',fill:'#93b7a1','font-size':11},Math.round(level*100)+'%');
    }
    for(let i=0;i<4;i++)node('text',{x:x(i),y:H-10,'text-anchor':'middle',fill:'#b0d5bd','font-size':12},stages[i]);
    for(let i=0;i<3;i++)if(valuesByStage[i]&&valuesByStage[i+1])node('line',{x1:x(i),y1:y(valuesByStage[i].equity),x2:x(i+1),y2:y(valuesByStage[i+1].equity),stroke:'#6be9aa','stroke-width':3.2,'stroke-linecap':'round'});
    for(let i=0;i<4;i++)if(valuesByStage[i]){
      const v=valuesByStage[i].equity;
      node('circle',{cx:x(i),cy:y(v),r:5.5,fill:'#8ff4c0',stroke:'#163a2a','stroke-width':2});
      node('text',{x:x(i),y:Math.max(13,y(v)-13),'text-anchor':'middle',fill:'#ebfff3','font-size':14,'font-weight':700},fmt(v));
    }
    if(!existing.length)node('text',{x:W/2,y:H/2,'text-anchor':'middle',fill:'#88b19a','font-size':14},'Нет рассчитанных этапов');
    plot.replaceChildren(svg);
  }
  function resetView(){
    for(const k of ['win','tie','lose','equity'])setText(k,'—');
    for(const k of ['winbar','tiebar','losebar'])$(k).style.width='0%';
    setText('handdist','Появится после расчёта.');setText('threats','Появятся после расчёта.');
    setText('modeLabel','—');setText('confidence','—');setText('status','Выберите карты и запустите расчёт.');
    setText('nextMeta','Рассчитайте шансы, чтобы увидеть влияние каждой возможной следующей карты.');
    $('nextMap').replaceChildren();updatePot();
  }
  function showRows(id,items,total){
    const box=$(id);box.replaceChildren();
    for(const [name,n] of items){if(!n)continue;const row=document.createElement('div');row.className='detail';
      const a=document.createElement('span'),b=document.createElement('b');a.textContent=name;b.textContent=fmt(n/total);row.append(a,b);box.append(row)}
    if(!box.children.length)box.textContent='В расчёте такие ситуации не встретились.';
  }
  function renderNext(nextStats,exact,opts,mean){
    const box=$('nextMap');box.replaceChildren();
    if(stage!==1&&stage!==2){setText('nextMeta','Следующая карта доступна только на флопе и тёрне.');return}
    const excluded=new Set([...opts.hero,...opts.board,...(opts.fixedOpponent||[])]);
    const samples=nextStats.filter(x=>x&&x.total).map(x=>x.total);
    const low=samples.length?Math.min(...samples):0;
    setText('nextMeta',(stage===1?'Эквити после возможного тёрна':'Эквити после возможного ривера')+' · '+(exact?'точный перебор':`Монте-Карло, минимум ${low} выборок на карту`)+' · нажмите на карту для продолжения.');
    for(let s=0;s<4;s++)for(let r=12;r>=0;r--){
      const id=s*13+r,b=document.createElement('button');b.type='button';
      const val=nextStats[id],eq=val&&val.weightTotal?val.equity/val.weightTotal:null;
      b.className='nextcard'+(C.isRed(id)?' red':'')+(eq===null?' neutral':eq>=mean+.035?' good':eq<=mean-.035?' bad':' neutral');
      b.disabled=excluded.has(id)||!val||!val.total;
      const rank=C.RANKS[r]==='T'?'10':C.RANKS[r];
      const rankSpan=document.createElement('strong');rankSpan.textContent=rank+C.SYMBOLS[C.SUITS[s]];
      const percent=document.createElement('span');percent.textContent=excluded.has(id)?'·':eq===null?'—':fmt(eq);
      b.append(rankSpan,percent);
      b.title=excluded.has(id)?'Карта уже известна':`${C.label(id)} · эквити ${eq===null?'недостаточно данных':fmt(eq)} · ${val?.total||0} исходов`;
      b.setAttribute('aria-label',b.title);
      b.onclick=()=>{
        if(running)return;
        checkpoint();if(stage===1){cards[5]=id;stage=2}else if(stage===2){cards[6]=id;stage=3}
        closePicker();changed();render();
        setText('status','Карта '+C.label(id)+' открыта. Нажмите «Рассчитать шансы», чтобы обновить анализ.');
      };box.append(b)
    }
    const legend=document.createElement('div');legend.className='next-legend';
    legend.innerHTML='<span><em></em>Выше среднего</span><span><em></em>Ниже среднего</span><span><em></em>Близко к среднему</span>';
    box.append(legend);
  }
  function present(res,exact,elapsed,nextStats,opts){
    const {total,wins,ties,losses,equity,dist,threat,weightTotal}=res;
    setText('win',fmt(wins/weightTotal));setText('tie',fmt(ties/weightTotal));setText('lose',fmt(losses/weightTotal));setText('equity',fmt(equity/weightTotal));
    $('winbar').style.width=fmt(wins/weightTotal);$('tiebar').style.width=fmt(ties/weightTotal);$('losebar').style.width=fmt(losses/weightTotal);
    lastEquity=equity/weightTotal;
    const ci=exact?null:C.equityCI95(res);
    setText('confidence',exact?'Точный расчёт':ci?`${fmt(ci.low)}–${fmt(ci.high)} (≈95% ДИ; ESS ${Math.round(ci.effectiveSamples)})`:'Недостаточно выборок');
    updatePot();saveEquitySnapshot(opts,lastEquity,exact,ci);
    showRows('handdist',C.NAMES.map((n,i)=>[n,dist[i]]).reverse(),weightTotal);
    showRows('threats',C.NAMES.map((n,i)=>[n,threat[i]]).reverse(),weightTotal);
    setText('modeLabel',exact?'Точный перебор':'Метод Монте-Карло');
    setText('status',(exact?'Точный перебор: ':'Симуляции: ')+total.toLocaleString('ru-RU')+' исходов за '+elapsed.toFixed(1)+' с.'+(exact?' Без ошибки Монте-Карло.':' Приближённая оценка.'));
    renderNext(nextStats,exact,opts,lastEquity);
  }
  // Worker executes the unchanged poker mathematics outside the UI thread.
  // The source is embedded in index.html so file:// offline opening still works.
  function runInWorker(opts,exact,count){
    return new Promise((resolve,reject)=>{
      let worker,url,settled=false;
      const finish=(kind,value)=>{
        if(settled)return;settled=true;
        if(worker){worker.terminate();if(workerThread===worker)workerThread=null}
        if(url)URL.revokeObjectURL(url);
        cancelWorkerNow=null;
        kind==='resolve'?resolve(value):reject(value);
      };
      try{
        const source=$('pokerWorkerSource')?.textContent;
        if(!source)throw new Error('Код фонового расчёта не найден');
        url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
        worker=new Worker(url);workerThread=worker;
      }catch(err){err.workerUnavailable=true;finish('reject',err);return}
      cancelWorkerNow=()=>finish('resolve',{cancelled:true});
      worker.onmessage=({data})=>{
        if(data?.type==='progress'){
          $('progressbar').style.width=fmt(data.done/data.count);
          setText('status',`Фоновый расчёт: ${data.done.toLocaleString('ru-RU')} / ${data.count.toLocaleString('ru-RU')}`);
        }else if(data?.type==='done')finish('resolve',data);
        else if(data?.type==='error')finish('reject',new Error(data.message));
      };
      worker.onerror=evt=>{evt.preventDefault();const err=new Error('Рабочий поток недоступен: '+(evt.message||'неизвестная ошибка'));err.workerUnavailable=true;finish('reject',err)};
      try{worker.postMessage({type:'run',options:{...opts,range:undefined,ranges:opts.ranges.map(x=>[...x])},exact,iterations:count})}
      catch(err){err.workerUnavailable=true;finish('reject',err)}
    });
  }
  const sleep=()=>new Promise(done=>setTimeout(done,0));
  async function runOnMain(opts,exact,count,id){
    const res=C.startResult(),nextStats=Array(52).fill(null);
    const generator=exact?C.exactTrials(opts):null,sim=exact?null:C.createSimulation(opts);
    const start=performance.now(),chunk=exact?170:110;
    for(let base=0;base<count;base+=chunk){
      for(let i=base;i<Math.min(base+chunk,count);i++){
        const trial=exact?generator.next().value:sim.next();if(!trial)throw new Error('Не удалось получить результат');
        const weight=trial.weight||1,outcome=C.addResult(res,trial.heroRank,trial.opponentRanks,weight);
        if(trial.nextCard!==null){
          const stat=nextStats[trial.nextCard]||(nextStats[trial.nextCard]={total:0,weightTotal:0,equity:0});
          stat.total++;stat.weightTotal+=weight;stat.equity+=weight*outcome.share;
        }
      }
      $('progressbar').style.width=fmt(res.total/count);
      setText('status',`Совместимый режим: ${res.total.toLocaleString('ru-RU')} / ${count.toLocaleString('ru-RU')}`);
      await sleep();if(cancelled||id!==runNumber)return {cancelled:true};
    }
    return {res,nextStats,elapsed:(performance.now()-start)/1000};
  }
  async function run(){
    if(running)return;
    const known=getKnown(),fixed=fixedOpponent(),ranges=rangeSettings(),range=ranges[0];
    if(!known){setText('status','Выберите все карты текущего этапа.');return}
    if(partialVillain()){setText('status','Укажите обе карты соперника или сбросьте их.');return}
    const empty=ranges.findIndex((r,i)=>needsRange(i)&&!r.size);
    if(empty>=0){setText('status','Выберите хотя бы одну стартовую руку для игрока '+(empty+1)+'.');return}
    const opts={hero:known.slice(0,2),board:known.slice(2),opponents,range,ranges,fixedOpponent:fixed};
    const exact=opponents===1&&(opts.board.length>=4||fixed&&opts.board.length>=3);
    const count=exact?C.exactCount(opts):Number($('iterations').value);
    const id=++runNumber;running=true;cancelled=false;
    closePicker();setText('status','Подготовка фонового расчёта…');
    $('progress').classList.remove('hidden');$('cancel').classList.remove('hidden');$('progressbar').style.width='0%';
    render();renderRange();
    try{
      let result;
      try{result=await runInWorker(opts,exact,count)}
      catch(err){if(!err.workerUnavailable)throw err;
        setText('status','Worker недоступен, запускаю совместимый режим без блокировки интерфейса.');
        result=await runOnMain(opts,exact,count,id);
      }
      if(cancelled||id!==runNumber||result.cancelled){setText('status','Расчёт остановлен.');return}
      if(!result.res.total)throw new Error('Нет допустимых исходов для заданного диапазона');
      present(result.res,exact,result.elapsed,result.nextStats,opts);
    }catch(err){if(!cancelled)setText('status','Ошибка: '+err.message)}
    finally{running=false;cancelWorkerNow=null;
      $('progress').classList.add('hidden');$('cancel').classList.add('hidden');
      render();renderRange();
    }
  }
  function applyQuick(){
    if(running)return;
    const raw=$('quickCards').value.trim();
    try{
      if(!raw)throw new Error('Введите карты, например As Kh | Qd Jh 2c');
      const sections=raw.split('|').map(x=>x.trim().split(/[\s,;]+/).filter(Boolean));
      if(sections.length>3)throw new Error('Используйте не более двух разделителей |');
      let hand,board,foe=[];
      if(sections.length===1){
        const all=sections[0];hand=all.slice(0,2);board=all.slice(2);
      }else{
        hand=sections[0];board=sections[1];foe=sections[2]||[];
      }
      if(hand.length!==2)throw new Error('Укажите ровно две карты своей руки');
      if(![0,3,4,5].includes(board.length))throw new Error('На столе должно быть 0, 3, 4 или 5 карт');
      if(foe.length!==0&&foe.length!==2)throw new Error('Укажите ровно две карты соперника или оставьте поле пустым');
      const textCards=[...hand,...board,...foe];
      const nums=textCards.map(x=>C.parseCard(x));
      if(nums.some(x=>x===null))throw new Error('Неверное обозначение карты. Пример: As, 10h, Q♦');
      if(new Set(nums).size!==nums.length)throw new Error('Одна карта не может встречаться дважды');
      checkpoint();stage=[0,3,4,5].indexOf(board.length);
      cards=[...nums.slice(0,2+board.length),...Array(5-board.length).fill(null)];
      villain=foe.length?nums.slice(-2):[null,null];
      equitySnaps=[];snapKey=null;
      closePicker();changed();render();renderRange();
      setText('quickStatus','Карты применены. Теперь можно рассчитать шансы.');
    }catch(err){setText('quickStatus','Ошибка: '+err.message)}
  }
  const validCard=x=>x===null||Number.isInteger(x)&&x>=0&&x<52;
  const safeClasses=arr=>Array.isArray(arr)?new Set(arr.filter(x=>typeof x==='string'&&C.ALL_CLASSES.has(x))):new Set();
  const safeAmount=(x,fallback)=>typeof x==='string'&&x.length<30&&x.trim()!==''&&Number.isFinite(Number(x))&&Number(x)>=0?x:String(fallback);
  function normalizeHand(item){
    if(!item||typeof item!=='object'||!Array.isArray(item.cards)||item.cards.length!==7||!item.cards.every(validCard))return null;
    const v=Array.isArray(item.villain)?item.villain:[null,null];
    if(v.length!==2||!v.every(validCard)||(v[0]===null)!==(v[1]===null))return null;
    const st=item.stage;
    if(!Number.isInteger(st)||st<0||st>3)return null;
    const active=item.cards.slice(0,2+boardSizes[st]);
    if(active.some(c=>c===null))return null;
    const all=[...active,...v].filter(x=>x!==null);
    if(new Set(all).size!==all.length)return null;
    const n=Number(item.opponents);
    if(!Number.isInteger(n)||n<1||n>9)return null;
    const oldMode=typeof item.rangeMode==='string'&& (item.rangeMode==='custom'||Object.hasOwn(C.PRESETS,item.rangeMode))?item.rangeMode:'random';
    const oldCustom=Array.isArray(item.custom)?item.custom:[];
    const rangeConfigs=Array.from({length:9},(_,i)=>{
      const raw=Array.isArray(item.playerRanges)?item.playerRanges[i]:null;
      if(raw&&typeof raw==='object')return {mode:raw.mode==='custom'||Object.hasOwn(C.PRESETS,raw.mode)?raw.mode:'random',custom:[...safeClasses(raw.custom)]};
      return {mode:oldMode,custom:[...safeClasses(oldCustom)]};
    });
    if(rangeConfigs.slice(0,n).some((r,i)=>!(i===0&&v[0]!==null)&&r.mode==='custom'&&!r.custom.length))return null;
    return {id:typeof item.id==='number'&&Number.isFinite(item.id)?item.id:Date.now()+Math.random(),
      when:typeof item.when==='string'?item.when.slice(0,60):new Date().toLocaleString('ru-RU'),
      cards:item.cards.slice(0,2+boardSizes[st]).concat(Array(7-2-boardSizes[st]).fill(null)),villain:v.slice(),
      stage:st,opponents:n,playerRanges:rangeConfigs,
      iterations:['2000','10000','50000'].includes(String(item.iterations))?String(item.iterations):'10000',
      pot:safeAmount(item.pot,100),call:safeAmount(item.call,25),
      name:typeof item.name==='string'?item.name.trim().slice(0,80):'',notes:typeof item.notes==='string'?item.notes.trim().slice(0,500):''};
  }
  function makeHand(){return normalizeHand({id:Date.now()+Math.random(),when:new Date().toLocaleString('ru-RU'),
    cards:cards.slice(),villain:villain.slice(),stage,opponents,
    playerRanges:playerRanges.map(p=>({mode:p.mode,custom:[...p.custom]})),
    iterations:$('iterations').value,pot:$('pot').value,call:$('call').value,
    name:$('handName').value,notes:$('handNotes').value});}
  function readHistory(){try{const v=JSON.parse(localStorage.getItem(STORE)||'[]');return Array.isArray(v)?v.slice(0,20).map(normalizeHand).filter(Boolean):[]}catch{return []}}
  function writeHistory(){try{localStorage.setItem(STORE,JSON.stringify(history));return true}catch{setText('historyStatus','Браузер запретил локальное сохранение.');return false}}
  function save(){
    if(running)return;
    const item=makeHand();if(!item){setText('historyStatus','Заполните карты и выберите непустые диапазоны, затем сохраните раздачу.');return}
    history.unshift(item);history=history.slice(0,20);
    if(writeHistory()){setText('historyStatus','Раздача сохранена в этом браузере.');renderHistory()}
  }
  function load(item){
    if(running)return;
    const data=normalizeHand(item);if(!data){setText('historyStatus','Некорректная раздача.');return}
    checkpoint();cards=data.cards.slice();villain=data.villain.slice();stage=data.stage;opponents=data.opponents;
    playerRanges=data.playerRanges.map(r=>({mode:r.mode,custom:new Set(r.custom)}));activeOpponent=Math.min(activeOpponent,opponents-1);
    $('iterations').value=data.iterations;$('pot').value=data.pot;$('call').value=data.call;
    $('handName').value=data.name;$('handNotes').value=data.notes;
    equitySnaps=[];snapKey=null;closePicker();changed();render();renderRange();
    setText('historyStatus','Раздача загружена. Нажмите «Рассчитать шансы».');
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function renderHistory(){
    const box=$('history');box.replaceChildren();const search=$('historySearch').value.toLowerCase().trim();
    const filtered=history.filter(item=>(item.name+' '+item.notes+' '+item.cards.slice(0,2).map(C.label).join(' ')).toLowerCase().includes(search));
    setText('historyCount',`${filtered.length} из ${history.length} раздач`);
    if(!filtered.length){box.textContent=history.length?'Нет совпадений.':'Пока нет сохранённых раздач.';return}
    filtered.forEach(item=>{
      const row=document.createElement('div');row.className='historyitem';
      const desc=document.createElement('div'),title=document.createElement('strong');
      title.textContent=(item.name?item.name+' · ':'')+item.cards.slice(0,2).map(C.label).join(' ')+' · '+stages[item.stage||0];
      const small=document.createElement('small');small.textContent=item.when+' · '+item.opponents+' соперн.'+(item.villain?.every(c=>c!==null)?' · известный оппонент':'');
      desc.append(title,small);
      if(item.notes){const note=document.createElement('small');note.textContent=item.notes;note.className='historynote';desc.append(note)}
      const actions=document.createElement('div');actions.className='history-actions';
      const open=document.createElement('button');open.className='button';open.textContent='Открыть';open.onclick=()=>load(item);
      const del=document.createElement('button');del.className='button';del.textContent='×';del.title='Удалить раздачу';del.setAttribute('aria-label','Удалить раздачу');
      del.onclick=()=>{history=history.filter(h=>h.id!==item.id);writeHistory();renderHistory()};
      actions.append(open,del);row.append(desc,actions);box.append(row)
    });
  }
  function exportHistory(){
    if(running)return;
    const current=makeHand();
    const payload={format:'poker-masel',version:1,exportedAt:new Date().toISOString(),history,current};
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;
    a.download='Poker-Masel-backup-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    setText('historyStatus',`Экспортировано ${history.length} сохранённых раздач${current?' и текущая раздача':' '}.`);
  }
  async function importHistory(file){
    if(running||!file)return;
    if(file.size>1024*1024){setText('historyStatus','Файл слишком большой (максимум 1 МБ).');return}
    try{
      const data=JSON.parse(await file.text());
      if(!data||data.format!=='poker-masel'||data.version!==1||!Array.isArray(data.history)||data.history.length>500)throw new Error('Неверный формат резервной копии');
      const imported=data.history.map(normalizeHand).filter(Boolean),current=data.current?normalizeHand(data.current):null;
      const merged=[...imported,...history];const unique=new Set();const next=[];
      for(const item of merged){
        const key=JSON.stringify([item.cards,item.villain,item.stage,item.opponents,item.playerRanges,item.name,item.notes]);
        if(!unique.has(key)){unique.add(key);next.push(item)}
        if(next.length===20)break;
      }
      if(!imported.length&&!current)throw new Error('Не найдено корректных раздач');
      history=next;writeHistory();renderHistory();
      if(current){load(current);setText('historyStatus',`Импортировано ${imported.length} раздач; текущая раздача из файла открыта. Всего сохранено ${history.length} (максимум 20).`)}
      else setText('historyStatus',`Импортировано ${imported.length} раздач. Всего сохранено ${history.length} (максимум 20).`);
    }catch(e){setText('historyStatus','Импорт не выполнен: '+e.message)}
  }
  $('minus').onclick=()=>{if(!running&&opponents>1){checkpoint();opponents--;activeOpponent=Math.min(activeOpponent,opponents-1);changed();render();renderRange()}};
  $('plus').onclick=()=>{if(!running&&opponents<9){checkpoint();opponents++;changed();render();renderRange()}};
  $('clear').onclick=()=>{checkpoint();cards=Array(7).fill(null);villain=[null,null];equitySnaps=[];snapKey=null;closePicker();changed();render()};
  $('clearVillain').onclick=()=>{checkpoint();villain=[null,null];closePicker();changed();render()};
  $('example').onclick=()=>{checkpoint();cards=['As','Ks','Qs','Js','2d'].map(C.parseCard).concat([null,null]);villain=[null,null];equitySnaps=[];snapKey=null;stage=1;closePicker();changed();render()};
  $('rangeMode').onchange=e=>{checkpoint();activeCfg().mode=e.target.value;changed();render();renderRange()};
  $('copyRanges').onclick=()=>{if(running)return;checkpoint();const cfg=activeCfg();for(let i=0;i<opponents;i++)if(i!==activeOpponent)playerRanges[i]={mode:cfg.mode,custom:new Set(cfg.custom)};changed();render();renderRange();setText('status','Диапазон скопирован всем соперникам.')};
  $('rangeEdit').onclick=()=>{$('rangePanel').classList.toggle('hidden');updateRangeMeta()};
  $('rangeClear').onclick=()=>{checkpoint();activeCfg().custom=new Set();changed();render();renderRange()};
  $('rangeAll').onclick=()=>{checkpoint();activeCfg().custom=new Set(C.ALL_CLASSES);changed();render();renderRange()};
  $('iterations').onchange=changed;$('pot').oninput=updatePot;$('call').oninput=updatePot;
  $('run').onclick=run;$('cancel').onclick=()=>{cancelled=true;if(cancelWorkerNow)cancelWorkerNow()};$('save').onclick=save;
  $('exportHistory').onclick=exportHistory;
  $('importHistory').onclick=()=>$('importFile').click();
  $('importFile').onchange=async e=>{await importHistory(e.target.files?.[0]);e.target.value=''};
  $('historySearch').oninput=renderHistory;
  $('applyQuick').onclick=applyQuick;
  $('quickCards').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applyQuick()}};
  $('undo').onclick=undo;
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&selected!==null){closePicker();render()}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey){
      const tag=e.target?.tagName;
      if(!['INPUT','TEXTAREA','SELECT'].includes(tag)&&!e.target?.isContentEditable){e.preventDefault();undo()}
    }
  });
  // Installation is offered only in browsers that issue a PWA install prompt.
  let installPrompt=null;
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;
    $('installApp').hidden=false;setText('installStatus','Приложение готово к установке.');
  });
  $('installApp').onclick=async()=>{if(!installPrompt)return;
    const p=installPrompt;installPrompt=null;$('installApp').hidden=true;
    await p.prompt();const result=await p.userChoice;
    setText('installStatus',result?.outcome==='accepted'?'Запрос на установку принят.':'Установка отменена.');
  };
  window.addEventListener('appinstalled',()=>{$('installApp').hidden=true;setText('installStatus','Приложение установлено.')});
  if(window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)
    setText('installStatus','Poker Masel запущен как приложение.');
  if(location.protocol==='file:')setText('offlineStatus','HTML-файл работает офлайн. Для установки на iPhone откройте опубликованный сайт по HTTPS.');
  else if('serviceWorker' in navigator && (location.protocol==='https:'||['localhost','127.0.0.1'].includes(location.hostname))){
    setText('offlineStatus','Подготовка к работе без сети…');
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
      .then(()=>navigator.serviceWorker.ready)
      .then(()=>setText('offlineStatus','Готово к работе без сети. Можно добавить приложение на домашний экран.'))
      .catch(()=>setText('offlineStatus','Не удалось подготовить автономный запуск. Проверьте подключение и перезагрузите страницу.'));
  }else setText('offlineStatus','Автономный запуск недоступен в этом режиме браузера. Для установки откройте HTTPS-ссылку в Safari.');

  history=readHistory();render();renderRange();updatePot();renderHistory();renderTimeline();
})();
