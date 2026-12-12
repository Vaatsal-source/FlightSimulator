import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read('public/models/carrier/carrier.glb')
const top = 42.9
const res = 2
const occ = new Set()
let lo=[1e9,1e9], hi=[-1e9,-1e9]
const hist = new Map()
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue
  const m = node.getWorldMatrix()
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION'); const ind = p.getIndices()
    const v=[0,0,0]; const P=[]
    for (let i=0;i<pos.getCount();i++){ pos.getElement(i,v); P.push([m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]]) }
    const n = ind ? ind.getCount() : P.length
    for (let t=0;t<n;t+=3){ const a=P[ind?ind.getScalar(t):t],b=P[ind?ind.getScalar(t+1):t+1],c=P[ind?ind.getScalar(t+2):t+2]
      const ys=[a[1],b[1],c[1]]; const ymin=Math.min(...ys), ymax=Math.max(...ys)
      if (ymax-ymin>0.8) continue
      const yy=(ys[0]+ys[1]+ys[2])/3; const key=Math.round(yy); hist.set(key,(hist.get(key)??0)+1)
      if (Math.abs(yy-top)>3) continue
      const minx=Math.min(a[0],b[0],c[0]),maxx=Math.max(a[0],b[0],c[0]),minz=Math.min(a[2],b[2],c[2]),maxz=Math.max(a[2],b[2],c[2])
      const d=(b[2]-c[2])*(a[0]-c[0])+(c[0]-b[0])*(a[2]-c[2]); if(Math.abs(d)<1e-9) continue
      for(let x=Math.floor(minx/res);x<=maxx/res;x++)for(let z=Math.floor(minz/res);z<=maxz/res;z++){ const px=x*res,pz=z*res
        const l1=((b[2]-c[2])*(px-c[0])+(c[0]-b[0])*(pz-c[2]))/d, l2=((c[2]-a[2])*(px-c[0])+(a[0]-c[0])*(pz-c[2]))/d, l3=1-l1-l2
        if(l1>=0&&l2>=0&&l3>=0){ occ.add(x+','+z); lo=[Math.min(lo[0],px),Math.min(lo[1],pz)]; hi=[Math.max(hi[0],px),Math.max(hi[1],pz)] } }
    }
  }
}

// Rasterise to 4 m cells: z rows from stern (-416) to bow (416), fill each row between its first and last occupied cell.
const CELL=4
const x0=Math.floor(lo[0]/CELL)*CELL, z0=Math.floor(lo[1]/CELL)*CELL
const cols=Math.ceil((hi[0]-x0)/CELL)+2, rows=Math.ceil((hi[1]-z0)/CELL)+2
const lines=[]
let inside=0
for(let r=0;r<rows;r++){
  let first=-1,last=-1
  for(let c=0;c<cols;c++){ let hit=false
    for(let dx=0;dx<CELL/res&&!hit;dx++)for(let dz=0;dz<CELL/res&&!hit;dz++) if(occ.has((Math.round(x0/res)+c*CELL/res+dx)+','+(Math.round(z0/res)+r*CELL/res+dz))) hit=true
    if(hit){ if(first<0)first=c; last=c } }
  lines.push(first<0?'':`${first}-${last}`)
  if(first>=0) inside+=last-first+1
}
console.log('cells',inside,'area m2',inside*CELL*CELL, 'rows',rows,'cols',cols)
fs.writeFileSync('src/config/carrierDeckMask.ts', `/**
 * The whole flight deck of the carrier model (public/models/carrier/carrier.glb), the part of it level with the deck, as one span of
 * cells per row. Baked by scripts/bake-carrier-deck.mjs: rows run from the stern to the bow (z, 4 m each from Z0) and a span is the
 * first and last column (x, 4 m each from X0, in the model's own frame before the ship is widened) that is deck.
 */
export const DECK_MASK = { cell: ${CELL}, x0: ${x0}, z0: ${z0}, spans: ${JSON.stringify(lines)} } as const
`)
