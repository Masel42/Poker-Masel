'use strict';
/* Runs inside a dedicated Web Worker; PokerCore is embedded ahead of this source. */
self.onmessage = ({data}) => {
  if (!data || data.type !== 'run') return;
  try {
    const incoming = data.options;
    const opts = {...incoming,
      ranges: incoming.ranges.map(v => new Set(v)),
      range: new Set(incoming.ranges[0])};
    const exact = Boolean(data.exact);
    const count = exact ? PokerCore.exactCount(opts) : data.iterations;
    if (!Number.isInteger(count) || count <= 0 || count > 1000000)
      throw new Error('Неверное количество исходов');
    const res = PokerCore.startResult(), nextStats = Array(52).fill(null);
    const gen = exact ? PokerCore.exactTrials(opts) : null;
    const sim = exact ? null : PokerCore.createSimulation(opts);
    const chunk = exact ? 400 : 320;
    const started = performance.now();
    for (let base=0; base<count; base+=chunk) {
      for (let i=base; i<Math.min(base+chunk,count); i++) {
        const trial=exact ? gen.next().value : sim.next();
        if (!trial) throw new Error('Не удалось получить результат');
        const weight=trial.weight || 1;
        const outcome=PokerCore.addResult(res,trial.heroRank,trial.opponentRanks,weight);
        if (trial.nextCard !== null) {
          const stat=nextStats[trial.nextCard] || (nextStats[trial.nextCard]={total:0,weightTotal:0,equity:0});
          stat.total++;
          stat.weightTotal+=weight;
          stat.equity+=weight*outcome.share;
        }
      }
      if (base===0 || (base/chunk)%4===0 || base+chunk>=count)
        self.postMessage({type:'progress',done:res.total,count});
    }
    self.postMessage({type:'done',res,nextStats,elapsed:(performance.now()-started)/1000});
  } catch(e) {
    self.postMessage({type:'error',message:String(e?.message || e)});
  }
};
