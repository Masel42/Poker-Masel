'use strict';
/* Poker Masel calculation core — no DOM or external dependencies. */
const PokerCore = (() => {
  const RANKS='23456789TJQKA', ORDER='AKQJT98765432';
  const SUITS=['s','h','d','c'], SYMBOLS={s:'♠',h:'♥',d:'♦',c:'♣'};
  const NAMES=['Старшая карта','Пара','Две пары','Сет','Стрит','Флеш','Фулл-хаус','Каре','Стрит-флеш'];
  const DECK=Array.from({length:52},(_,i)=>i);
  const label=c => c===null||c===undefined?'':(RANKS[c%13]==='T'?'10':RANKS[c%13])+SYMBOLS[SUITS[Math.floor(c/13)]];
  const isRed=c=>c!==null&&c!==undefined&&[1,2].includes(Math.floor(c/13));
  const parseCard=s=>{const m=/^(10|[2-9TJQKA])([shdc♠♥♦♣])$/i.exec(s);if(!m)return null;const r=(m[1]==='10'?'T':m[1]).toUpperCase(),ss={'♠':'s','♥':'h','♦':'d','♣':'c'}[m[2]]||m[2].toLowerCase();return SUITS.indexOf(ss)*13+RANKS.indexOf(r)};
  function evaluate(cs){
    if(cs.length<5||cs.length>7)throw new Error('Для оценки нужны 5–7 карт');
    const cnt=new Int8Array(15),bySuit=[[],[],[],[]];
    for(const c of cs){const r=c%13+2;cnt[r]++;bySuit[(c/13)|0].push(r)}
    const straight=rs=>{const seen=new Set(rs);if(seen.has(14))seen.add(1);for(let hi=14;hi>=5;hi--)if([0,1,2,3,4].every(d=>seen.has(hi-d)))return hi;return 0};
    const flush=bySuit.find(x=>x.length>=5);
    if(flush){const s=straight(flush);if(s)return [8,s]}
    const groups=[];for(let r=14;r>=2;r--)if(cnt[r])groups.push([cnt[r],r]);
    groups.sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
    const quads=groups.find(g=>g[0]===4);if(quads)return [7,quads[1],Math.max(...groups.filter(g=>g[1]!==quads[1]).map(g=>g[1]))];
    const triples=groups.filter(g=>g[0]>=3),pairs=groups.filter(g=>g[0]>=2);
    if(triples.length){const another=pairs.find(g=>g[1]!==triples[0][1]);if(another)return [6,triples[0][1],another[1]]}
    if(flush)return [5,...flush.sort((a,b)=>b-a).slice(0,5)];
    const s=straight(groups.map(g=>g[1]));if(s)return [4,s];
    if(triples.length)return [3,triples[0][1],...groups.filter(g=>g[1]!==triples[0][1]).slice(0,2).map(g=>g[1])];
    if(pairs.length>=2)return [2,pairs[0][1],pairs[1][1],Math.max(...groups.filter(g=>g[1]!==pairs[0][1]&&g[1]!==pairs[1][1]).map(g=>g[1]))];
    if(pairs.length)return [1,pairs[0][1],...groups.filter(g=>g[1]!==pairs[0][1]).slice(0,3).map(g=>g[1])];
    return [0,...groups.slice(0,5).map(g=>g[1])];
  }
  function compare(a,b){for(let i=0;i<Math.max(a.length,b.length);i++){const d=(a[i]||0)-(b[i]||0);if(d)return Math.sign(d)}return 0}
  function partialCategory(cs){const counts=Array(13).fill(0);cs.forEach(c=>counts[c%13]++);const max=Math.max(...counts),pairs=counts.filter(n=>n>=2).length;return max===4?7:max===3&&pairs>1?6:max===3?3:pairs>=2?2:pairs===1?1:0}
  function cardClass(a,b){const x=RANKS[a%13],y=RANKS[b%13];if(x===y)return x+x;const higher=ORDER.indexOf(x)<ORDER.indexOf(y)?x:y,lower=higher===x?y:x;return higher+lower+(Math.floor(a/13)===Math.floor(b/13)?'s':'o')}
  const MATRIX=Array.from({length:13},(_,r)=>Array.from({length:13},(_,c)=>r===c?ORDER[r]+ORDER[r]:r<c?ORDER[r]+ORDER[c]+'s':ORDER[c]+ORDER[r]+'o'));
  const ALL_CLASSES=new Set(MATRIX.flat());
  function fromGroups(pairs,suited,offsuit){const set=new Set();for(const p of pairs.split(/\s+/).filter(Boolean))set.add(p);for(const s of suited.split(/\s+/).filter(Boolean))set.add(s+'s');for(const o of offsuit.split(/\s+/).filter(Boolean))set.add(o+'o');return set}
  const PRESETS={
    random:new Set(ALL_CLASSES),
    tight:fromGroups('AA KK QQ JJ TT 99 88 77','AK AQ AJ AT KQ KJ QJ JT T9','AK AQ AJ KQ'),
    balanced:fromGroups('AA KK QQ JJ TT 99 88 77 66 55 44 33 22','AK AQ AJ AT A9 A8 A7 A5 A4 KQ KJ KT K9 QJ QT Q9 JT J9 T9 98 87 76 65','AK AQ AJ AT A9 KQ KJ KT QJ QT JT'),
    loose:new Set([...ALL_CLASSES].filter(x=>{
      if(x.length===2)return true;
      const high=RANKS.indexOf(x[0])+2,low=RANKS.indexOf(x[1])+2;
      if(x[2]==='s')return high===14||high===13&&low>=5||high===12&&low>=6||high===11&&low>=6||high===10&&low>=6||high-low<=2;
      return high===14||high===13&&low>=8||high===12&&low>=9||high===11&&low>=9||high===10&&low>=9;
    }))
  };
  function rangePct(classes){let n=0;for(const s of classes)n+=s.length===2?6:s.endsWith('s')?4:12;return 100*n/1326}
  function eligibleCombos(known,range){const used=new Set(known),a=[];for(let i=0;i<52;i++)if(!used.has(i))for(let j=i+1;j<52;j++)if(!used.has(j)&&range.has(cardClass(i,j)))a.push([i,j]);return a}
  function validate(hero,board,n,fixedOpponent=null){
    const extra=fixedOpponent||[],known=[...hero,...board,...extra];
    if(hero.length!==2||board.length>5||n<1||n>9||(extra.length!==0&&extra.length!==2)||
       known.some(x=>!Number.isInteger(x)||x<0||x>=52)||new Set(known).size!==known.length)
      throw new Error('Некорректные карты или количество соперников');
  }
  // Weighted Monte-Carlo. Sequential proposal probabilities depend on blocked cards;
  // the importance weight (product of eligible counts) removes order-of-dealing bias.
  const startResult=()=>({total:0,weightTotal:0,weightSquared:0,wins:0,ties:0,losses:0,equity:0,equitySquares:0,
    weightedSqEquity:0,weightedSqEquity2:0,dist:Array(9).fill(0),threat:Array(9).fill(0)});
  function addResult(res,heroRank,opponentRanks,weight=1){
    if(!Number.isFinite(weight)||weight<=0)throw new Error('Некорректный вес симуляции');
    res.total++;res.weightTotal+=weight;res.weightSquared+=weight*weight;
    res.dist[heroRank[0]]+=weight;let best=heroRank,winners=1;const threats=new Set();
    for(const r of opponentRanks){if(compare(r,heroRank)>0)threats.add(r[0]);const cmp=compare(r,best);if(cmp>0){best=r;winners=1}else if(cmp===0)winners++}
    for(const cat of threats)res.threat[cat]+=weight;
    const losing=compare(heroRank,best)<0,share=losing?0:1/winners;
    if(losing)res.losses+=weight;else if(winners>1)res.ties+=weight;else res.wins+=weight;
    res.equity+=weight*share;res.equitySquares+=weight*share*share;
    res.weightedSqEquity+=weight*weight*share;res.weightedSqEquity2+=weight*weight*share*share;
    return {outcome:losing?'lose':winners>1?'tie':'win',share};
  }
  function createSimulation({hero,board,opponents,range=PRESETS.random,ranges=null,fixedOpponent=null}){
    validate(hero,board,opponents,fixedOpponent);
    const extras=fixedOpponent||[],known=[...hero,...board,...extras],missing=5-board.length;
    const settings=ranges||Array(opponents).fill(range);
    if(!Array.isArray(settings)||settings.length!==opponents)throw new Error('Для каждого соперника нужен диапазон');
    const startIndex=extras.length?1:0;
    const allRanges=settings.slice(startIndex);
    if(allRanges.some(r=>!r||typeof r.has!=='function'||!r.size))throw new Error('Пустой диапазон одного из соперников');
    const bases=allRanges.map(r=>eligibleCombos(known,r));
    if(bases.some(c=>!c.length))throw new Error('Диапазон соперника не содержит допустимых рук после исключения известных карт');
    const remaining=DECK.filter(c=>!known.includes(c));
    const allRandom=allRanges.every(r=>r.size===169);
    function next(){
      // Restart only on blocked dead ends. The weight corrects the conditional
      // sequential proposal; no opponent gets preferential card probabilities.
      for(let attempt=0;attempt<160;attempt++){
        const used=new Uint8Array(52);known.forEach(c=>used[c]=1);
        const holes=extras.length?[extras.slice()]:[];let failed=false,weight=1;
        if(allRandom){
          const available=remaining.slice();
          for(let p=0;p<allRanges.length;p++){
            const i=Math.floor(Math.random()*available.length);const first=available.splice(i,1)[0];
            const j=Math.floor(Math.random()*available.length);const second=available.splice(j,1)[0];
            holes.push([first,second]);used[first]=used[second]=1;
          }
        }else{
          for(let p=0;p<bases.length;p++){
            let count=0,pick=null;
            if(allRanges[p].size===169){
              const avail=remaining.filter(c=>!used[c]);
              count=avail.length*(avail.length-1)/2;
              if(count){const a=Math.floor(Math.random()*avail.length),first=avail.splice(a,1)[0];
                pick=[first,avail[Math.floor(Math.random()*avail.length)]]}
            }else{
              // Reservoir selection is uniform among combos still possible now.
              for(const pair of bases[p])if(!used[pair[0]]&&!used[pair[1]]){count++;if(Math.random()*count<1)pick=pair}
            }
            if(!pick){failed=true;break}
            weight*=count;holes.push(pick);used[pick[0]]=used[pick[1]]=1;
          }
        }
        if(failed)continue;
        const avail=remaining.filter(c=>!used[c]),nextBoard=[];
        for(let i=0;i<missing;i++){const j=i+Math.floor(Math.random()*(avail.length-i));[avail[i],avail[j]]=[avail[j],avail[i]];nextBoard.push(avail[i])}
        const finalBoard=[...board,...nextBoard];
        return {heroRank:evaluate([...hero,...finalBoard]),opponentRanks:holes.map(h=>evaluate([...h,...finalBoard])),nextCard:nextBoard[0]??null,weight};
      }
      throw new Error('Диапазоны соперников несовместимы с блокировками карт. Расширьте их или уменьшите число соперников.');
    }
    return {next,possibleHands:bases.map(c=>c.length)};
  }
  function* exactTrials({hero,board,range,fixedOpponent=null}){
    validate(hero,board,1,fixedOpponent);
    if((fixedOpponent&&board.length<3)||(!fixedOpponent&&board.length<4))
      throw new Error('Для этой ситуации точный перебор недоступен');
    const known=[...hero,...board,...(fixedOpponent||[])],remain=DECK.filter(c=>!known.includes(c));
    if(fixedOpponent){
      if(board.length===5){yield {heroRank:evaluate([...hero,...board]),opponentRanks:[evaluate([...fixedOpponent,...board])],nextCard:null};return}
      if(board.length===4){for(const river of remain){const final=[...board,river];yield {heroRank:evaluate([...hero,...final]),opponentRanks:[evaluate([...fixedOpponent,...final])],nextCard:river}}return}
      // Flop: ordered turn/river outcomes, so the next-card analysis is exact too.
      for(const turn of remain)for(const river of remain){if(turn===river)continue;const final=[...board,turn,river];yield {heroRank:evaluate([...hero,...final]),opponentRanks:[evaluate([...fixedOpponent,...final])],nextCard:turn}}
      return;
    }
    const combos=eligibleCombos(known,range);
    const cache=new Map();for(const river of remain)if(board.length===4)cache.set(river,evaluate([...hero,...board,river]));
    const fixedHero=board.length===5?evaluate([...hero,...board]):null;
    for(const pair of combos){
      if(board.length===5)yield {heroRank:fixedHero,opponentRanks:[evaluate([...pair,...board])],nextCard:null};
      else for(const river of remain){if(river===pair[0]||river===pair[1])continue;yield {heroRank:cache.get(river),opponentRanks:[evaluate([...pair,...board,river])],nextCard:river}}
    }
  }
  function exactCount({hero,board,range,fixedOpponent=null}){
    if(fixedOpponent){validate(hero,board,1,fixedOpponent);return board.length===5?1:board.length===4?44:board.length===3?45*44:0}
    const len=eligibleCombos([...hero,...board],range).length;return len*(board.length===4?44:1)
  }
  // Best possible opponent hand for the currently visible board, ignoring future streets.
  function nuts(hero,board){
    validate(hero,board,1);
    if(board.length<3)return null;
    const own=evaluate([...hero,...board]),pairs=eligibleCombos([...hero,...board],PRESETS.random);
    let higher=0,equal=0;
    for(const pair of pairs){const cmp=compare(evaluate([...pair,...board]),own);if(cmp>0)higher++;else if(cmp===0)equal++}
    return {isNuts:higher===0,higher,equal,total:pairs.length};
  }
  function outs(hero,board,fixedOpponent=null){if(board.length!==3&&board.length!==4)return null;const known=[...hero,...board],blocked=[...known,...(fixedOpponent||[])];if(known.some(c=>c===null||c===undefined))return null;const current=evaluate(known),remain=DECK.filter(c=>!blocked.includes(c)),category=[],any=[];for(const c of remain){const rank=evaluate([...known,c]);if(rank[0]>current[0])category.push(c);if(compare(rank,current)>0)any.push(c)}return {category,any,total:remain.length}}
  function requiredEquity(pot,call){if(!Number.isFinite(pot)||!Number.isFinite(call)||pot<0||call<0||(pot===0&&call===0))return null;return call/(pot+2*call)}
  // EV is net incremental profit relative to folding now. Assumptions: one call,
  // opponent's uncalled bet equals call, no rake, no later betting or side pots.
  function callEV(pot,call,equity){
    if(requiredEquity(pot,call)===null||!Number.isFinite(equity)||equity<0||equity>1)return null;
    return equity*(pot+2*call)-call;
  }
  function breakEvenCall(pot,equity){
    if(!Number.isFinite(pot)||pot<0||!Number.isFinite(equity)||equity<0||equity>1)return null;
    if(equity>=.5)return Infinity;
    return equity*pot/(1-2*equity);
  }
  function equityCI95(res){
    const n=res.total;if(n<2||!res.weightTotal||!Number.isFinite(res.weightSquared))return null;
    const mean=res.equity/res.weightTotal;
    const ess=res.weightTotal*res.weightTotal/res.weightSquared;
    // Self-normalized importance-sampling standard error; normal approximation.
    const raw=Math.max(0,res.weightedSqEquity2-2*mean*res.weightedSqEquity+mean*mean*res.weightSquared);
    const correction=ess>1?ess/(ess-1):1;
    const se=Math.sqrt(raw*correction)/res.weightTotal;
    const half=1.96*se;
    return {low:Math.max(0,mean-half),high:Math.min(1,mean+half),half,standardError:se,effectiveSamples:ess};
  }
  return {RANKS,ORDER,SUITS,SYMBOLS,NAMES,DECK,MATRIX,ALL_CLASSES,PRESETS,label,isRed,parseCard,evaluate,compare,partialCategory,cardClass,rangePct,eligibleCombos,validate,startResult,addResult,createSimulation,exactTrials,exactCount,nuts,outs,requiredEquity,callEV,breakEvenCall,equityCI95};
})();
