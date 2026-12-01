"""Alur sungai untuk frontend/src/lib/petaLaut.ts (SUNGAI). Butuh: npm pack @geo-maps/earth-rivers-10m (badan sungai OSM),
pip install global-land-mask numpy pillow scipy scikit-image. Langkah 1 rasterisasi, langkah 2 jalur termurah hulu -> laut."""
import json, numpy as np
from PIL import Image, ImageDraw
from global_land_mask import globe
LA0,LA1,LO0,LO1,R=-4.0,2.0,100.0,110.0,0.004
H=int((LA1-LA0)/R); W=int((LO1-LO0)/R)
img=Image.new('1',(W,H),0); dr=ImageDraw.Draw(img)
d=json.load(open('gm/package/map.geo.json'))
n=0
for poly in d['geometries'][0]['coordinates']:
  ring=poly[0]
  if not any(LO0<p[0]<LO1 and LA0<p[1]<LA1 for p in ring): continue
  pts=[((p[0]-LO0)/R,(LA1-p[1])/R) for p in ring]
  dr.polygon(pts,fill=1); n+=1
riv=np.array(img,dtype=bool)
la=LA1-(np.arange(H)+0.5)*R; lo=LO0+(np.arange(W)+0.5)*R
LO,LA=np.meshgrid(lo,la)
sea=~globe.is_land(LA,LO)
np.save('riv.npy',riv); np.save('sea.npy',sea)
print(n,H,W,riv.mean())

# ---- langkah 2 ----
import numpy as np, json
from scipy.ndimage import binary_dilation
from skimage.graph import MCP_Geometric
LA1,LO0,R=2.0,100.0,0.004
riv=np.load('riv.npy'); sea=np.load('sea.npy')
rivd=binary_dilation(riv,iterations=1)
cost=np.where(rivd,1.0,30.0)
def rc(la,lo): return (int((LA1-la)/R), int((lo-LO0)/R))
def ll(r,c): return [round(LA1-(r+0.5)*R,4), round(LO0+(c+0.5)*R,4)]
def dp(pts,eps):
  if len(pts)<3: return pts
  a,b=np.array(pts[0]),np.array(pts[-1]); d=b-a; n=np.hypot(*d) or 1e-9
  dist=[abs(d[1]*(p[0]-a[0])-d[0]*(p[1]-a[1]))/n for p in pts]
  i=int(np.argmax(dist))
  if dist[i]>eps: return dp(pts[:i+1],eps)[:-1]+dp(pts[i:],eps)
  return [pts[0],pts[-1]]
SUNGAI={'Siak':(0.525,101.43),'Musi':(-3.0,104.70),'Batanghari':(-1.62,103.55),'Indragiri':(-0.37,103.0),'Kapuas':(-0.04,109.33)}
out={}
for nama,(la,lo) in SUNGAI.items():
  s=rc(la,lo); m=MCP_Geometric(cost); cum,_=m.find_costs([s])
  cs=np.where(sea,cum,np.inf); e=np.unravel_index(np.argmin(cs),cs.shape)
  path=m.traceback(e)
  pts=[ll(r,c) for r,c in path][::-1]   # muara -> hulu
  darat=sum(1 for r,c in path if not rivd[r,c] and not sea[r,c])
  simp=dp(pts,0.006)
  out[nama]=simp
  print(nama,'muara',pts[0],'len',len(path),'darat',darat,'titik',len(simp))
json.dump(out,open('sungai.json','w'))
