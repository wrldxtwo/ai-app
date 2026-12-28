"""Makes ui/head-mesh.js, the hologram's head, from MakeHuman's CC0 data.
Usage: python3 tools/make-head.py <makehuman data folder>   (needs numpy; the folder holds 3dobjs/ and targets.npz)
"""
import base64, json, pathlib, sys
import numpy as np
B = sys.argv[1].rstrip('/') + '/'
z=np.load(B+'3dobjs/base.npz'); V=z['coord'].astype(float); F=z['fvert']; G=z['group']
fg=z['fgstr'].tobytes().decode(); g=list(z['fgidx']); names=[fg[a:(g[1:]+[len(fg)])[i]] for i,a in enumerate(g)]
T=np.load(B+'targets.npz')
def tgt(k,w=1.0):
    d=np.zeros_like(V); d[T['targets/'+k+'.index']]=T['targets/'+k+'.vector']*1e-3*w; return d
# An even blend of every face type in the set: no particular person.
W=V.copy()
for e in ('caucasian','asian','african'):
    W+=tgt(f'macrodetails/{e}-male-young',.7/3)+tgt(f'macrodetails/{e}-female-young',.3/3)
W+=tgt('macrodetails/universal-male-young-averagemuscle-averageweight',.7)+tgt('macrodetails/universal-female-young-averagemuscle-averageweight',.3)
def unit(k): return sum(tgt(f'expression/units/{e}/{k}',1/3) for e in ('caucasian','asian','african'))
W+=unit('mouth-corner-puller')*.22
M={'open':unit('mouth-open'),'blink':unit('eye-left-closure')+unit('eye-right-closure'),'brow':unit('eyebrows-left-up')+unit('eyebrows-right-up'),'wide':unit('mouth-retraction'),'round':unit('mouth-pursing')}
top=W[F[G==names.index('body')]].reshape(-1,3)[:,1].max()
body=F[G==names.index('body')]; body=body[W[body][:,:,1].min(1)>top-2.75]
eyes=F[(G==names.index('helper-l-eye'))|(G==names.index('helper-r-eye'))]
f=np.vstack([body,eyes]); used,inv=np.unique(f,return_inverse=True); f=inv.reshape(-1,4)
isbody=len(body)
tri=np.vstack([f[:,[0,1,2]],f[:,[0,2,3]]]); tri=tri[(tri[:,0]!=tri[:,1])&(tri[:,1]!=tri[:,2])&(tri[:,2]!=tri[:,0])]
P=W[used]; c=(P.min(0)+P.max(0))/2; c[0]=0; s=2/(P[:,1].max()-P[:,1].min()); P=(P-c)*s
eye=np.isin(used,eyes).astype(np.uint8)
# The inside of the mouth, nose and lids: behind the skin when seen from the front. Marked so it is drawn dark.
grid={}
for a in P[(P[:,2]>0)]:
    k=(round(a[0]/.03),round(a[1]/.03)); grid[k]=max(grid.get(k,-9),a[2])
def skin(a):
    k=(round(a[0]/.03),round(a[1]/.03)); return max(grid.get((k[0]+i,k[1]+j),-9) for i in(-1,0,1) for j in(-1,0,1))
inner=np.array([(abs(a[0])<.36 and -.56<a[1]<.02 and a[2]>-.1 and skin(a)-a[2]>.1) for a in P])
eye=eye.astype(np.uint8); eye[inner&(eye==0)]=2; print('inner',inner.sum())
print(P.min(0),P.max(0),len(P),len(tri),eye.sum())
q=lambda a:base64.b64encode(a.tobytes()).decode()
out={'count':len(P),'points':q(np.round(P*16000).astype('<i2')),'faces':q(tri.astype('<u2')),'eye':q(eye),'moves':{}}
for k,d in M.items():
    d=d[used]*s; i=np.where(np.abs(d).max(1)>2e-4)[0]; out['moves'][k]={'at':q(i.astype('<u2')),'by':q(np.round(d[i]*16000).astype('<i2'))}; print(k,len(i),np.abs(d).max())
(pathlib.Path(__file__).parent.parent/'ui'/'head-mesh.js').open('w').write('"use strict";\n// A head for the hologram, blended evenly from every face type in MakeHuman, so it is nobody in particular.\n// MakeHuman\'s base mesh and targets are CC0 (makehumancommunity.org). Points and moves are 16-bit, 16000 to a unit.\nwindow.HEAD = '+json.dumps(out)+';\n')
