import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const content=fs.readFileSync(new URL('../src/core.js',import.meta.url),'utf8');
const C=vm.runInNewContext(content+'\nPokerCore;');
const cards=(s)=>s.split(' ').map(t=>{const n=C.parseCard(t);assert.notEqual(n,null,'invalid card '+t);return n});
const rank=(s)=>C.evaluate(cards(s));
const eq=(actual,expected)=>assert.equal(JSON.stringify(actual),JSON.stringify(expected));
// Correct identification, wheel straights, flushes, hand kickers, two trips.
eq(rank('As Ks Qs Js Ts 2d 3c'),[8,14]);
eq(rank('As 2s 3s 4s 5s Kd Qh'),[8,5]);
eq(rank('As Ad Ac Ah Ks Qs 2d'),[7,14,13]);
eq(rank('As Ad Ac Ah 2s 2d Ks'),[7,14,13]); // Pair of twos must not replace the king kicker
eq(rank('As Ad Ac Ks Kh Kd 2d'),[6,14,13]);
eq(rank('As Ks Qs Js 8s 2s 3d'),[5,14,13,12,11,8]);
eq(rank('As 2d 3h 4c 5s Kd Qs'),[4,5]);
eq(rank('As Ad Ac 2c 3s 4d 5d'),[4,5]);
eq(rank('As Ad 2c 2d Qs Qh Ks'),[2,14,12,13]);
assert(C.compare(rank('As Ad Qs Jd 9c 4h 3s'),rank('As Ah Qh Jc 8s 4d 3c'))>0);
assert(C.compare(rank('As Ks Qs Js Ts 2c 3d'),rank('Ad Kd Qd Jd Td 4c 5h'))===0);
assert(C.isRed(C.parseCard('Ah'))&&C.isRed(C.parseCard('Ad')));
assert(!C.isRed(C.parseCard('As'))&&!C.isRed(C.parseCard('Ac')));
assert.equal(C.ALL_CLASSES.size,169);
assert.equal(C.eligibleCombos([],C.PRESETS.random).length,1326);
assert.equal(C.rangePct(C.PRESETS.random),100);
assert.equal(C.cardClass(C.parseCard('As'),C.parseCard('Kh')),'AKo');
assert.equal(C.cardClass(C.parseCard('As'),C.parseCard('Ks')),'AKs');
assert.equal(C.cardClass(C.parseCard('As'),C.parseCard('Ah')),'AA');
assert.equal(C.requiredEquity(100,25),1/6);
assert.equal(C.requiredEquity(-1,20),null);
assert.equal(C.exactCount({hero:cards('As Kd'),board:cards('2s 3d 4c 5h'),range:C.PRESETS.random}),45540);
assert.equal(C.exactCount({hero:cards('As Kd'),board:cards('2s 3d 4c 5h 6c'),range:C.PRESETS.random}),990);
// Verify 7-card evaluator against an independent 5-card evaluator for 1,500 arbitrary seven-card deals.
function five(hand){
 let ranks=hand.map(c=>c%13+2),count=new Map();for(let r of ranks)count.set(r,(count.get(r)||0)+1);
 const flush=hand.every(c=>Math.floor(c/13)===Math.floor(hand[0]/13));
 const uniq=[...new Set(ranks)];if(uniq.includes(14))uniq.push(1);
 let str=0;for(let h=14;h>=5;h--)if([0,1,2,3,4].every(d=>uniq.includes(h-d))){str=h;break}
 const group=[...count].map(([r,n])=>[n,r]).sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
 if(flush&&str)return [8,str];
 if(group[0][0]===4)return [7,group[0][1],group[1][1]];
 if(group[0][0]===3&&group[1][0]===2)return [6,group[0][1],group[1][1]];
 if(flush)return [5,...ranks.sort((a,b)=>b-a)];
 if(str)return [4,str];
 if(group[0][0]===3)return [3,group[0][1],...group.slice(1).map(v=>v[1])];
 if(group[0][0]===2&&group[1][0]===2)return [2,group[0][1],group[1][1],group[2][1]];
 if(group[0][0]===2)return [1,group[0][1],...group.slice(1).map(v=>v[1])];
 return [0,...ranks.sort((a,b)=>b-a)];
}
function independentSeven(hand){let best=null;for(let a=0;a<7;a++)for(let b=a+1;b<7;b++){const h=hand.filter((_,i)=>i!==a&&i!==b),v=five(h);if(!best||C.compare(v,best)>0)best=v}return best}
for(let t=0;t<1500;t++){
 const d=C.DECK.slice();for(let i=0;i<7;i++){const j=i+Math.floor(Math.random()*(52-i));[d[i],d[j]]=[d[j],d[i]]}
 const hand=d.slice(0,7);eq(C.evaluate(hand),independentSeven(hand));
}
// Guaranteed split: royal flush on board, exact river 1 opponent.
let res=C.startResult();for(const t of C.exactTrials({hero:cards('2c 3d'),board:cards('As Ks Qs Js Ts'),range:C.PRESETS.random}))C.addResult(res,t.heroRank,t.opponentRanks);
assert.equal(res.total,990);assert.equal(res.ties,990);assert.equal(res.equity,495);
// Guaranteed victory: hero's royal flush cannot be beaten.
res=C.startResult();for(const t of C.exactTrials({hero:cards('As Ks'),board:cards('Qs Js Ts 2d 3c'),range:C.PRESETS.random}))C.addResult(res,t.heroRank,t.opponentRanks);
assert.equal(res.total,990);assert.equal(res.wins,990);
// Monte Carlo samples return legal rankings and proper partition.
const sim=C.createSimulation({hero:cards('As Kd'),board:cards('Qs Jc 2c'),opponents:3,range:C.PRESETS.balanced});
res=C.startResult();for(let i=0;i<900;i++){const t=sim.next();C.addResult(res,t.heroRank,t.opponentRanks)}
assert.equal(res.total,900);assert.equal(res.wins+res.ties+res.losses,900);assert(res.equity>=0&&res.equity<=900);
console.log('PASS: 1500 independent hand comparisons, combinations, ranges, exact 990-outcome cases, Monte Carlo, pot odds, suit colors.');
// v0.4: known opponent, conditional next-card equity, and current-board nuts.
const fixed=cards('Kd Kh');
const flopOpts={hero:cards('As Ah'),board:cards('2s 3s 4c'),range:C.PRESETS.random,fixedOpponent:fixed,opponents:1};
assert.equal(C.exactCount(flopOpts),1980);
res=C.startResult();
const counts=Array(52).fill(0);
for(const t of C.exactTrials(flopOpts)){
  assert.equal(t.opponentRanks.length,1);assert.notEqual(t.nextCard,null);
  C.addResult(res,t.heroRank,t.opponentRanks);counts[t.nextCard]++;
}
assert.equal(res.total,1980);
assert.equal(counts.filter(n=>n===44).length,45);
assert.equal(counts.filter(n=>n===0).length,7);
assert(res.equity>0&&res.equity<1980);
const turnOpts={...flopOpts,board:cards('2s 3s 4c Qc')};
assert.equal(C.exactCount(turnOpts),44);
assert.equal([...C.exactTrials(turnOpts)].length,44);
const riverOpts={...flopOpts,board:cards('2s 3s 4c Qc 5c')};
assert.equal(C.exactCount(riverOpts),1);
assert.equal([...C.exactTrials(riverOpts)].length,1);
assert(C.nuts(cards('As Ks'),cards('Qs Js Ts 2d 3c')).isNuts);
assert(C.nuts(cards('2c 3d'),cards('As Ks Qs Js Ts')).isNuts); // Board royal: nobody can beat it
assert.equal(C.outs(cards('As Ks'),cards('Qs Js 2d'),fixed).total,45);
const fixedSim=C.createSimulation({...flopOpts,opponents:3});
for(let i=0;i<250;i++){const t=fixedSim.next();assert.equal(t.opponentRanks.length,3);assert(Number.isInteger(t.nextCard))}
assert.throws(()=>C.createSimulation({...flopOpts,fixedOpponent:cards('As Kh')}));
console.log('PASS v0.4: fixed opponent, 1,980 ordered flop outcomes, 44-card turn, river, next-card buckets and blocked-card handling.');
