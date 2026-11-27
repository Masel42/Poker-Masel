import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const context={};vm.createContext(context);vm.runInContext(fs.readFileSync(new URL('../src/core.js', import.meta.url),'utf8')+'\nthis.C=PokerCore;',context);
const C=context.C, cs=s=>s.split(' ').map(C.parseCard);
const random=C.PRESETS.random;
// Ordered opponent-specific ranges must be respected and cannot share any physical card.
let opts={hero:cs('2s 3s'),board:cs('As Ks Qs 7d 4c'),opponents:2,
  ranges:[new Set(['AA']),new Set(['KQo'])]};
let sim=C.createSimulation(opts);let result=C.startResult();
for(let i=0;i<600;i++){
  const x=sim.next();assert.equal(x.opponentRanks.length,2);
  assert.equal(x.weight>0,true);C.addResult(result,x.heroRank,x.opponentRanks,x.weight);
}
assert.equal(result.total,600);assert.equal(result.weightTotal>600,true);
assert.equal(Math.abs(result.wins+result.ties+result.losses-result.weightTotal)/result.weightTotal<1e-10,true);
assert(C.equityCI95(result).effectiveSamples<=600.01);
// On river enumerate disjoint specific opponent ranges (ordered players) and compare
// importance-weighted MC to uniform legal combinations.
const hero=cs('Ah 8d'),board=cs('6c Qd 6s 8s Ac');
const ranged=[new Set(['AA','KK','AKs']),new Set(['QQ','KQo','AJs'])];
const p1=C.eligibleCombos([...hero,...board],ranged[0]);
const p2=C.eligibleCombos([...hero,...board],ranged[1]);
let truth=C.startResult();
for(const x of p1)for(const y of p2)if(!x.some(c=>y.includes(c)))
  C.addResult(truth,C.evaluate([...hero,...board]),[C.evaluate([...x,...board]),C.evaluate([...y,...board])]);
const target=truth.equity/truth.weightTotal;
sim=C.createSimulation({hero,board,opponents:2,ranges:ranged});result=C.startResult();
for(let i=0;i<12000;i++){const t=sim.next();C.addResult(result,t.heroRank,t.opponentRanks,t.weight)}
const observed=result.equity/result.weightTotal;
assert(target>0.2&&target<0.8);
assert(Math.abs(observed-target)<.04,`weighted MC ${observed} vs exact ${target}`);
assert(result.total===12000);assert(C.equityCI95(result).effectiveSamples>0);
// If a range is empty, a visible error is raised instead of fabricating an answer.
assert.throws(()=>C.createSimulation({hero,board,opponents:2,ranges:[random,new Set()]}),/Пустой диапазон/);
assert.throws(()=>C.createSimulation({hero,board,opponents:2,ranges:[random]}),/Для каждого/);
// Known first opponent means first range is deliberately ignored.
sim=C.createSimulation({hero:cs('As Kd'),board:cs('2s 3s 4c'),opponents:2,
 fixedOpponent:cs('Ah Kh'),ranges:[new Set(),new Set(['QQ'])]});
assert.equal(sim.next().opponentRanks.length,2);
console.log('PASS v0.6 math: independent ordered ranges, blockers, weighted equity vs exact enumeration, ESS, fixed opponent.');
