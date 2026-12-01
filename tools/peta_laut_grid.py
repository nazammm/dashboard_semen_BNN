"""Kisi laut untuk frontend/src/lib/petaLaut.ts.
pip install global-land-mask numpy ; python3 peta_laut_grid.py  -> laut.json (salin la0/lo0/r/nla/nlo/rle ke petaLaut.ts).
Nilai sel: 2 = laut lega (>= 70% air), 1 = selat sempit (30-70% air), 0 = darat."""
import numpy as np, json
from global_land_mask import globe
LA0,LA1,LO0,LO1,R=-7.0,4.6,95.0,112.0,0.04
nla=int(round((LA1-LA0)/R)); nlo=int(round((LO1-LO0)/R)); sub=4
la=LA0+(np.arange(nla*sub)+0.5)*R/sub; lo=LO0+(np.arange(nlo*sub)+0.5)*R/sub
LO,LA=np.meshgrid(lo,la)
w=(~globe.is_land(LA,LO)).reshape(nla,sub,nlo,sub).mean(axis=(1,3))
lv=np.where(w>=0.7,2,np.where(w>=0.3,1,0))
rows=[]
for r in range(nla):
  runs=[]; cur=lv[r,0]; n=0
  for v in lv[r]:
    if v==cur: n+=1
    else: runs.append(f'{cur}{np.base_repr(n,36).lower()}'); cur=v; n=1
  runs.append(f'{cur}{np.base_repr(n,36).lower()}')
  rows.append(','.join(runs))
s=';'.join(rows)
json.dump({'la0':LA0,'lo0':LO0,'r':R,'nla':nla,'nlo':nlo,'rle':s},open('laut.json','w'))
np.save('lv.npy',lv); print(nla,nlo,len(s))
