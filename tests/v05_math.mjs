import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const src=fs.readFileSync(new URL('../src/core.js',import.meta.url),'utf8');
const C=vm.runInNewContext(src+'\nPokerCore;');
const close=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} !== ${b}`);
// Pot is BEFORE villain's current bet, villain bets the same amount as hero must call.
close(C.requiredEquity(100,25),25/150);
close(C.callEV(100,25,.5),50);
close(C.callEV(100,25,0),-25);
close(C.callEV(100,25,1),125);
close(C.callEV(100,0,.5),50);
close(C.callEV(100,25,1/6),0);
close(C.breakEvenCall(100,.25),50);
close(C.breakEvenCall(100,0),0);
assert.equal(C.breakEvenCall(100,.5),Infinity);
assert.equal(C.breakEvenCall(100,.7),Infinity);
for(const args of [[-1,2,.7],[10,-1,.4],[10,2,-.1],[10,2,1.1],[0,0,.5]])assert.equal(C.callEV(...args),null);
for(const args of [[-1,.1],[1,-.1],[1,1.1]])assert.equal(C.breakEvenCall(...args),null);
const r=C.startResult(),hero=[8,14];
C.addResult(r,hero,[[8,14]]); // split 50%
C.addResult(r,hero,[[7,14,13]]); // win 100%
C.addResult(r,hero,[[8,14],[8,14]]); // three way tie 33.33%
C.addResult(r,[0,14,13,12,11,10],[[1,2,14,13,12]]); // lose
close(r.equity,.5+1+1/3);
close(r.equitySquares,.25+1+1/9);
const ci=C.equityCI95(r);
assert(ci.low>=0&&ci.high<=1&&ci.high>=ci.low);
assert(ci.standardError>0);
assert.equal(C.equityCI95(C.startResult()),null);
const deterministic=C.startResult();
for(let i=0;i<100;i++)C.addResult(deterministic,[8,14],[[0,14,13,12,11,10]]);
close(C.equityCI95(deterministic).half,0);
console.log('PASS v0.5 math: correct call EV / break-even sizes, multiway ties, confidence interval, invalid inputs');
