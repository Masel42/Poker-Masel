'use strict';
(function(){
  const C=PokerCore,$=id=>document.getElementById(id);
  const stages=['Префлоп','Флоп','Тёрн','Ривер'],boardSizes=[0,3,4,5];
  const SIMULATION_COUNT=10000;
  let cards=Array(7).fill(null),villain=[null,null],stage=0,opponents=1,selected=null;
  let running=false,cancelled=false,runNumber=0,cancelWorkerNow=null;
  const undoStack=[];
  let snapKey=null,equitySnaps=[]; // per-hand equity observations, no estimates for missing streets
  const startingHands=new Map();
  let highlightedHand=null;
  const handName=category=>category===3?'Тройка':C.NAMES[category];
  const fmt=v=>(100*v).toFixed(1)+'%';
  const threatPercent=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
  const currentKey=()=>JSON.stringify([cards.slice(0,2),villain,opponents]);
  const setText=(id,value)=>{$(id).textContent=value};
  const fixedOpponent=()=>villain.every(x=>x!==null)?villain.slice():null;
  const partialVillain=()=>villain.filter(x=>x!==null).length===1;
  const getSlot=i=>i<7?cards[i]:villain[i-7];
  const setSlot=(i,c)=>{if(i<7)cards[i]=c;else villain[i-7]=c};
  const usedCards=()=>[...cards.slice(0,2+boardSizes[stage]),...villain].filter(x=>x!==null);
  const getKnown=()=>{const inds=[0,1,...Array.from({length:boardSizes[stage]},(_,i)=>i+2)];return inds.every(i=>cards[i]!==null)?inds.map(i=>cards[i]):null};
  const visibleSlots=()=>[0,1,...Array.from({length:boardSizes[stage]},(_,i)=>i+2),7,8];
  function nextEmpty(from){const ids=visibleSlots(),idx=ids.indexOf(from);return [...ids.slice(idx+1),...ids.slice(0,idx)].find(i=>getSlot(i)===null)??from}
  // Undo records the current hand and opponent settings before a user edit.
  function checkpoint(){
    if(running)return;
    undoStack.push({cards:cards.slice(),villain:villain.slice(),stage,opponents});
    if(undoStack.length>35)undoStack.shift();
    setText('cardStatus','');
  }
  function undo(){
    if(running||!undoStack.length)return;
    ({cards,villain,stage,opponents}=undoStack.pop());
    closePicker();changed();render();
    setText('cardStatus','Последнее изменение раздачи отменено.');
  }
  function closePicker(){selected=null;$('picker').classList.add('hidden')}
  function changed(){runNumber++;resetView();renderTimeline()}
  function render(){
    $('stages').replaceChildren(...stages.map((name,i)=>{
      const b=document.createElement('button');b.textContent=name;b.className=i===stage?'active':'';b.disabled=running;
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
      b.onclick=()=>{
        openPicker(i);
        $('picker').scrollIntoView({block:'nearest'});
      };
      return b;
    }
    $('hole').replaceChildren(makeCard(0),makeCard(1));
    $('board').replaceChildren(...[2,3,4,5,6].map((i,j)=>makeCard(i,j>=boardSizes[stage])));
    $('villain').replaceChildren(makeCard(7),makeCard(8));
    const known=getKnown();
    $('run').disabled=running||!known||partialVillain();
    $('undo').disabled=running||!undoStack.length;
    $('clear').disabled=running||!usedCards().length;
    $('clearVillain').disabled=running||!villain.some(c=>c!==null);
    const visible=cards.slice(0,2+boardSizes[stage]).filter(card=>card!==null);
    const rank=visible.length>=5?C.evaluate(visible):null;
    const combination=rank?.[0]===8&&rank[1]===14?'Роял-флеш':handName(rank?.[0]??C.partialCategory(visible));
    setText('current',cards[0]===null||cards[1]===null?'—':combination);
    highlightStartingHand();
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
  function renderReferences(){
    const table=$('preflop-table');
    const headings=table.createTHead().insertRow();
    const corner=document.createElement('th');
    headings.append(corner);
    for(const rank of C.ORDER){
      const heading=document.createElement('th');
      heading.scope='col';heading.textContent=rank;headings.append(heading);
    }
    const body=table.createTBody();
    for(const [index,hands] of C.MATRIX.entries()){
      const row=body.insertRow();
      const heading=document.createElement('th');
      heading.scope='row';heading.textContent=C.ORDER[index];row.append(heading);
      for(const hand of hands){
        const cell=row.insertCell();
        cell.textContent=hand;
        cell.className=hand.length===2?'pair':hand.endsWith('s')?'suited':'offsuit';
        startingHands.set(hand,cell);
      }
    }

    const examples=[
      ['Роял-флеш','От десятки до туза одной масти.','A♠ K♠ Q♠ J♠ 10♠'],
      ['Стрит-флеш','Пять подряд одной масти.','9♥ 8♥ 7♥ 6♥ 5♥'],
      ['Каре','Четыре карты одного ранга.','K♠ K♥ K♦ K♣ 4♣'],
      ['Фулл-хаус','Тройка и пара.','Q♠ Q♥ Q♦ 8♣ 8♠'],
      ['Флеш','Пять карт одной масти.','A♦ J♦ 8♦ 5♦ 2♦'],
      ['Стрит','Пять подряд. Туз может быть младшим в A–2–3–4–5.','8♠ 7♦ 6♣ 5♥ 4♠'],
      ['Тройка','Три карты одного ранга.','7♠ 7♥ 7♦ K♣ 3♠'],
      ['Две пары','Две карты одного ранга и две другого.','J♠ J♥ 5♦ 5♣ 2♠'],
      ['Пара','Две карты одного ранга.','9♠ 9♦ A♣ 6♥ 3♠'],
      ['Старшая карта','Если других комбинаций нет, сравниваются старшие карты.','A♠ J♥ 8♦ 5♣ 2♠'],
    ];
    const rankings=$('ranking-list');
    for(const [name,description,sample] of examples){
      const row=document.createElement('li');
      const title=document.createElement('strong');title.textContent=name;
      const explanation=document.createElement('p');explanation.textContent=description;
      const hand=document.createElement('div');hand.className='rank-example';
      for(const label of sample.split(' ')){
        const card=document.createElement('span');
        card.textContent=label;
        card.classList.toggle('red',/[♥♦]/.test(label));
        hand.append(card);
      }
      row.append(title,explanation,hand);rankings.append(row);
    }
  }
  function highlightStartingHand(){
    const hand=cards[0]===null||cards[1]===null?null:C.cardClass(cards[0],cards[1]);
    if(hand===highlightedHand)return;
    startingHands.get(highlightedHand)?.removeAttribute('aria-current');
    highlightedHand=hand;
    startingHands.get(hand)?.setAttribute('aria-current','true');
    setText('preflop-current','Ваша рука: '+(hand??'—'));
  }
  function saveEquitySnapshot(board,equity){
    const key=currentKey();if(snapKey!==key){snapKey=key;equitySnaps=[]}
    equitySnaps=equitySnaps.filter(x=>x.stage!==stage);
    equitySnaps.push({stage,board:board.slice(),equity});
    renderTimeline();
  }
  function renderTimeline(){
    const plot=$('trailPlot'),values=$('trailValues');
    const existing=currentKey()===snapKey?equitySnaps.filter(item=>item.stage<=stage&&item.board.every((c,i)=>c===cards[i+2])):[];
    const valuesByStage=stages.map((_,i)=>existing.find(x=>x.stage===i)||null);
    values.replaceChildren();
    for(let i=0;i<4;i++){
      const item=valuesByStage[i],card=document.createElement('div');card.className='trail-stage'+(item?'':' empty');
      const a=document.createElement('span');a.textContent=stages[i];const b=document.createElement('b');b.textContent=item?fmt(item.equity):'—';
      card.append(a,b);values.append(card);
    }
    setText('trailMeta',existing.length?`Рассчитано этапов: ${existing.length} из 4.`:'Рассчитайте шансы на разных этапах раздачи.');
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
    setText('handdist','Появится после расчёта.');
    setText('modeLabel','—');setText('status','Выберите карты и запустите расчёт.');
    $('threatSection').classList.add('hidden');
    $('nextSection').classList.add('hidden');
  }
  function renderDistribution(counts,total){
    const chart=$('handdist');
    chart.replaceChildren();
    for(let category=counts.length-1;category>=0;category--){
      if(!counts[category])continue;
      const percent=counts[category]/total;
      const row=document.createElement('div');row.className='distribution-row';
      const label=document.createElement('span');label.textContent=handName(category);
      const value=document.createElement('strong');value.textContent=fmt(percent);
      const bar=document.createElement('span');bar.className='distribution-bar';bar.setAttribute('aria-hidden','true');
      const fill=document.createElement('span');fill.style.width=fmt(percent);
      bar.append(fill);row.append(label,value,bar);chart.append(row);
    }
  }
  function renderThreats(counts,total,exact){
    const outcomes=counts.map((weight,category)=>({weight,category})).filter(outcome=>outcome.weight>0);
    outcomes.sort((a,b)=>b.weight-a.weight||b.category-a.category);
    const list=$('threatList');
    list.replaceChildren();
    for(const {weight,category} of outcomes){
      const row=document.createElement('div');
      const name=document.createElement('dt');
      name.textContent=category===8?'Стрит-флеш (включая роял-флеш)':handName(category);
      const chance=document.createElement('dd');
      const probability=weight/total;
      chance.textContent=probability<0.0001?'< 0,01%':threatPercent.format(probability);
      row.append(name,chance);list.append(row);
    }
    let note='Вероятность, что к вскрытию хотя бы один соперник обыграет вас с этой комбинацией.';
    if(!outcomes.length){
      note=exact?'При этих картах соперники не могут вас обыграть.':'В симуляции не встретилось раздач, в которых соперник вас обыграл.';
    }else if(opponents>1){
      note+=' Если соперников несколько, одна раздача может попасть в несколько строк.';
    }
    setText('threatNote',note);
    list.hidden=!outcomes.length;
    $('threatSection').classList.remove('hidden');
  }
  function renderNext(nextStats,exact,opts,mean){
    const box=$('nextMap');box.replaceChildren();
    if(stage!==1&&stage!==2)return;
    $('nextSection').classList.remove('hidden');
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
    const equityShare=equity/weightTotal;
    saveEquitySnapshot(opts.board,equityShare);
    renderDistribution(dist,weightTotal);
    renderThreats(threat,weightTotal,exact);
    setText('modeLabel',exact?'Точный перебор':'Метод Монте-Карло');
    setText('status',total.toLocaleString('ru-RU')+' исходов · '+elapsed.toFixed(1)+' с.');
    renderNext(nextStats,exact,opts,equityShare);
  }
  // Worker executes the unchanged poker mathematics outside the UI thread.
  // The source is embedded in index.html so file:// offline opening still works.
  function runInWorker(opts,exact,count){
    return new Promise((resolve,reject)=>{
      let worker,url,settled=false;
      const finish=(kind,value)=>{
        if(settled)return;settled=true;
        if(worker)worker.terminate();
        if(url)URL.revokeObjectURL(url);
        cancelWorkerNow=null;
        kind==='resolve'?resolve(value):reject(value);
      };
      try{
        const source=$('pokerWorkerSource')?.textContent;
        if(!source)throw new Error('Код фонового расчёта не найден');
        url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
        worker=new Worker(url);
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
    const known=getKnown(),fixed=fixedOpponent(),range=C.PRESETS.random;
    if(!known){setText('status','Выберите все карты текущего этапа.');return}
    if(partialVillain()){setText('status','Укажите обе карты соперника или сбросьте их.');return}
    const ranges=Array(opponents).fill(range);
    const opts={hero:known.slice(0,2),board:known.slice(2),opponents,range,ranges,fixedOpponent:fixed};
    const exact=opponents===1&&(opts.board.length>=4||fixed&&opts.board.length>=3);
    const count=exact?C.exactCount(opts):SIMULATION_COUNT;
    const id=++runNumber;running=true;cancelled=false;
    closePicker();setText('status','Подготовка фонового расчёта…');
    $('progress').classList.remove('hidden');$('cancel').classList.remove('hidden');$('progressbar').style.width='0%';
    render();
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
      render();
    }
  }
  $('minus').onclick=()=>{if(!running&&opponents>1){checkpoint();opponents--;changed();render()}};
  $('plus').onclick=()=>{if(!running&&opponents<9){checkpoint();opponents++;changed();render()}};
  $('clear').onclick=()=>{checkpoint();cards=Array(7).fill(null);villain=[null,null];equitySnaps=[];snapKey=null;closePicker();changed();render()};
  $('clearVillain').onclick=()=>{checkpoint();villain=[null,null];closePicker();changed();render()};
  $('run').onclick=run;
  $('cancel').onclick=()=>{cancelled=true;if(cancelWorkerNow)cancelWorkerNow()};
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

  renderReferences();render();renderTimeline();
})();
