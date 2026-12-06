import fs from 'node:fs'
const J = JSON.parse(fs.readFileSync('C:/Workspace/Projects/pgwhite/research/annotation-competition/packs/judgments-holdout60-993b2d90c9c5.json','utf8')).judgments
const r = await fetch('https://www.pgwhitelib.com/api/ac1test/export?format=json', { headers: { 'x-ac1-hs-export-token': process.env.AC1_TOKEN } })
const j = await r.json(); const all = Array.isArray(j) ? j : (j.rows ?? j.data)
const rows = all.filter(x => x.study_mode === 'study' && !x.session_public_id.startsWith('bb0fbe07'))
console.log('sessions', new Set(rows.map(x=>x.session_public_id)).size, 'rows', rows.length, 'sample', rows[0].quote_id, rows[0].tag_id)
const wilson = (k,n) => { if(!n) return [0,0]; const z=1.96,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d; return [c-h,c+h] }
const pct = (k,n) => { const [a,b]=wilson(k,n); return `${(100*k/n).toFixed(1)}% (${k}/${n}, CI ${(100*a).toFixed(0)}–${(100*b).toFixed(0)}%)` }
const rate = (f) => { const s=rows.filter(f); return pct(s.filter(x=>x.ticked===1).length, s.length) }
const SRC = { 'Flash':'from_deepseek_flash', 'Luna low':'from_gpt_6_luna_low', 'Luna medium':'from_gpt_6_luna_medium' }
console.log('\n## overall tick rate'); console.log('all tags', rate(()=>true))
for (const [n,c] of Object.entries(SRC)) console.log(n, rate(x=>x[c]===1))
for (const d of ['theme','rhetoric','technique']) { console.log('\n##', d); console.log('all', rate(x=>x.dimension===d)); for (const [n,c] of Object.entries(SRC)) console.log(n, rate(x=>x.dimension===d&&x[c]===1)) }
console.log('\n## by #models agreeing')
for (const k of [1,2,3]) console.log(k, rate(x=>(x.from_deepseek_flash+x.from_gpt_6_luna_low+x.from_gpt_6_luna_medium)===k))
console.log('\n## only-one-model tags'); for (const [n,c] of Object.entries(SRC)) console.log(n, rate(x=>x[c]===1&&(x.from_deepseek_flash+x.from_gpt_6_luna_low+x.from_gpt_6_luna_medium)===1))
// excerpt-level none
const ans = new Map(); for (const x of rows) ans.set(x.session_public_id+'|'+x.position, x)
const A=[...ans.values()]
const none=(f)=>{const s=A.filter(f);return pct(s.filter(x=>x.none_selected===1).length,s.length)}
console.log('\n## 都不合适 rate (per answer)', none(()=>true))
console.log('\n## disclosure: page2 only'); console.log('control p2', rate(x=>x.section===2&&x.experimental_group==='control')); console.log('disclosure p2', rate(x=>x.section===2&&x.experimental_group==='disclosure'))
console.log('control p1', rate(x=>x.section===1&&x.experimental_group==='control')); console.log('disclosure p1', rate(x=>x.section===1&&x.experimental_group==='disclosure'))
console.log('none p2 control', none(x=>x.section===2&&x.experimental_group==='control'), '| disclosure', none(x=>x.section===2&&x.experimental_group==='disclosure'))
console.log('\n## vs Daniel blind review')
const jd = x => { const q=J[x.quote_id]; if(!q) return 'nq'; const key=Object.keys(q).find(k=>k===x.tag_id||k.endsWith('-'+x.tag_label_zh)&&k.startsWith(x.dimension)); return key? q[key] : 'unjudged' }
for (const v of ['accept','unjudged','reject','nq']) { const s=rows.filter(x=>jd(x)===v); if(s.length) console.log(v, pct(s.filter(x=>x.ticked===1).length, s.length), 'distinct tags', new Set(s.map(x=>x.quote_id+x.tag_id)).size) }
// per tag lowest
const T={}; for (const x of rows){const k=x.quote_id+' '+x.tag_label_zh+' '+x.dimension; (T[k]??=[0,0,jd(x)]); T[k][0]+=x.ticked; T[k][1]++}
const L=Object.entries(T).map(([k,[a,n,v]])=>[k,a/n,n,v]).sort((a,b)=>a[1]-b[1])
console.log('\n## lowest 8'); for (const l of L.slice(0,8)) console.log(l[0], (100*l[1]).toFixed(0)+'%', 'n='+l[2], l[3])
console.log('## highest 5'); for (const l of L.slice(-5)) console.log(l[0], (100*l[1]).toFixed(0)+'%', 'n='+l[2], l[3])
console.log('tags <30% ticked', L.filter(l=>l[1]<0.3).length, 'of', L.length)
