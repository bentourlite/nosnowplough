"""Builds js/terrain.js: two mountain pictures, one overhead map, and the pistes and lifts drawn on them.

Terrain: Terrarium elevation tiles (AWS Open Data). Pistes and lifts: OpenStreetMap contributors (ODbL), via Overture Maps.
Only needed when pistes change.  pip install numpy pillow scipy shapely pyarrow requests
    python3 tools/build-terrain.py CACHE_DIR [OVERTURE_RELEASE]
"""
import sys,os,io,re,math,json,base64,pickle,threading,requests
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pyarrow.parquet as pq
from PIL import Image
from shapely import wkb
from shapely.geometry import LineString
from scipy.ndimage import map_coordinates,gaussian_filter,zoom
CACHE=sys.argv[1];REL=sys.argv[2] if len(sys.argv)>2 else '2026-12-16.0'
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','js','terrain.js');os.makedirs(CACHE,exist_ok=True)
_l=threading.local()
def http():
    if not hasattr(_l,'s'):_l.s=requests.Session();_l.s.mount('https://',requests.adapters.HTTPAdapter(max_retries=requests.adapters.Retry(5,backoff_factor=.5)))
    return _l.s

# ---- pistes and lifts from Overture, reading only the row groups that touch the domain
BOX=(6.33,45.38,6.47,45.505);BUCKET='https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
class Remote(io.RawIOBase):
    def __init__(s,url,n):s.u,s.n,s.p=url,n,0
    def readable(s):return True
    def seekable(s):return True
    def tell(s):return s.p
    def seek(s,o,w=0):s.p=o if w==0 else s.p+o if w==1 else s.n+o;return s.p
    def read(s,n=-1):
        n=min(n if n>=0 else s.n,s.n-s.p)
        if n<=0:return b''
        for _ in range(4):
            r=http().get(s.u,headers={'Range':f'bytes={s.p}-{s.p+n-1}'},timeout=40)
            if r.status_code==206 and len(r.content)==n:s.p+=n;return r.content
        raise IOError(r.status_code)
def features(kind):
    p=f'{CACHE}/{kind}-{REL}.pkl'
    if os.path.exists(p):return pickle.load(open(p,'rb'))
    t=http().get(BUCKET,params={'list-type':2,'prefix':f'release/{REL}/theme=base/type={kind}/'},timeout=30).text
    def one(a):
        f=pq.ParquetFile(Remote(BUCKET+a[0],int(a[1])));m=f.metadata;n=[m.row_group(0).column(i).path_in_schema for i in range(m.num_columns)];g=[]
        for i in range(m.num_row_groups):
            st={c:m.row_group(i).column(n.index('bbox.'+c)).statistics for c in('xmin','xmax','ymin','ymax')}
            if st['xmin'].min<=BOX[2] and st['xmax'].max>=BOX[0] and st['ymin'].min<=BOX[3] and st['ymax'].max>=BOX[1]:g.append(i)
        if not g:return []
        return [r for r in f.read_row_groups(g,columns=['geometry','bbox','class','names','source_tags']).to_pylist() if r['bbox']['xmin']<=BOX[2] and r['bbox']['xmax']>=BOX[0] and r['bbox']['ymin']<=BOX[3] and r['bbox']['ymax']>=BOX[1]]
    with ThreadPoolExecutor(12) as ex:rows=[r for x in ex.map(one,re.findall(r'<Key>([^<]*)</Key>.*?<Size>(\d+)',t)) for r in x]
    pickle.dump(rows,open(p,'wb'));return rows
DIF={'novice':0,'easy':1,'intermediate':2,'advanced':3};RUNS=[];LIFTS=[]
name=lambda r:(r['names'] or {}).get('primary') or dict(r['source_tags'] or []).get('piste:name') or ''
for r in features('land_use'):
    if r['class']!='downhill':continue
    g=wkb.loads(r['geometry']);d=DIF.get(dict(r['source_tags'] or []).get('piste:difficulty'))
    if g.geom_type=='LineString' and d is not None:RUNS.append((d,name(r),list(g.coords)))
for r in features('infrastructure'):
    g=wkb.loads(r['geometry']);big=r['class'] in('chair_lift','gondola','cable_car')
    if g.geom_type=='LineString' and (big or r['class'] in('platter','drag_lift')):LIFTS.append((name(r),[g.coords[0],g.coords[-1]] if big else list(g.coords)))

# ---- elevation
Z=14;N=2**Z;W0,E0,N0,S0=6.29,6.505,45.512,45.36
T=lambda la,lo:((lo+180)/360*N,(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*N)
x0,y0=T(N0,W0);x1,y1=T(S0,E0);X0,X1,Y0,Y1=map(int,(x0,x1,y0,y1));PX=156543.03*math.cos(math.radians(45.44))/N
def tile(a):
    x,y=a;p=f'{CACHE}/{x}_{y}.png'
    if not os.path.exists(p):open(p,'wb').write(http().get(f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{Z}/{x}/{y}.png',timeout=40).content)
    a=np.asarray(Image.open(p).convert('RGB')).astype(float);return x,y,a[...,0]*256+a[...,1]+a[...,2]/256-32768
A=np.zeros(((Y1-Y0+1)*256,(X1-X0+1)*256))
with ThreadPoolExecutor(8) as ex:
    for x,y,a in ex.map(tile,[(x,y) for x in range(X0,X1+1) for y in range(Y0,Y1+1)]):A[(y-Y0)*256:(y-Y0+1)*256,(x-X0)*256:(x-X0+1)*256]=a
A=gaussian_filter(A,.8);gy,gx=np.gradient(A,PX);nz=1/np.sqrt(gx**2+gy**2+1);nx,ny=-gx*nz,-gy*nz
def px(la,lo):x,y=T(la,lo);return (x-X0)*256,(y-Y0)*256
def shade(lx,ly,lz):return np.clip((nx*lx+ny*ly+nz*lz+.12)/1.05,0,1)
def dense(line,step=20):
    o=[]
    for (a0,b0),(a1,b1) in zip(line,line[1:]):
        m=max(1,int(math.hypot((a1-a0)*78000,(b1-b0)*111000)/step));o+=[(a0+(a1-a0)*i/m,b0+(b1-b0)*i/m) for i in range(m)]
    return o+[line[-1]]

class View:
    """Front view without perspective: across = metres to the right, depth = metres away, height = true altitude."""
    def __init__(s,la,lo,az,left,right,near,far,lo_z,hi_z,W=1280,H=560):
        s.c=px(la,lo);a=math.radians(az);s.f=(math.sin(a),-math.cos(a));s.r=(math.cos(a),math.sin(a));s.ds=9.
        s.left,s.right,s.near,s.lo,s.hi,s.W,s.H=left,right,near,lo_z,hi_z,W,H;s.n=int((far-near)/s.ds)
        U,D=np.meshgrid(np.linspace(left,right,W),near+np.arange(s.n)*s.ds)
        P=[s.c[1]+(U*s.r[1]+D*s.f[1])/PX,s.c[0]+(U*s.r[0]+D*s.f[0])/PX]
        s.A=map_coordinates(A,P,order=1,mode='constant',cval=0)
        s.S=map_coordinates(shade(s.r[0]*.8-s.f[0]*.18,s.r[1]*.8-s.f[1]*.18,.57),P,order=1,mode='nearest');s.cut(np.zeros(W,int))
    def cut(s,k):
        for c in range(s.W):s.A[:k[c],c]=0
        s.k=k;s.cm=np.maximum.accumulate(s.A,axis=0)
    def valley(s,a,b): # start the picture at the lowest ground between depths a and b
        i,j=int((a-s.near)/s.ds),int((b-s.near)/s.ds);st=i+np.argmin(s.A[i:j],axis=0)
        s.cut(np.array([int(np.median(st[max(0,c-25):c+26])) for c in range(s.W)]))
    def at(s,la,lo):
        x,y=px(la,lo);dx,dy=(x-s.c[0])*PX,(y-s.c[1])*PX
        return (dx*s.r[0]+dy*s.r[1]-s.left)/(s.right-s.left),int((dx*s.f[0]+dy*s.f[1]-s.near)/s.ds)
    def line(s,l):
        out=[];cur=[]
        for lo,la in dense(l):
            u,r=s.at(la,lo);c=int(u*s.W);ok=0<=c<s.W and s.k[c]<=r<s.n
            if ok:z=s.A[r,c];ok=z>=s.cm[max(0,r-3),c]-14 and z>s.lo+5
            if ok:cur.append((u*s.W,(s.hi-z)*s.H/(s.hi-s.lo)))
            else:out.append(cur);cur=[]
        out.append(cur)
        return [[v for a,b in q.simplify(.7).coords for v in(round(a/s.W,4),round(s.hi-b*(s.hi-s.lo)/s.H))] for q in(LineString(c) for c in out if len(c)>1) if q.length>=8]
    def lift(s,l):
        e=[]
        for lo,la in(l[0],l[-1]):
            u,r=s.at(la,lo);c=int(u*s.W)
            if not(0<=c<s.W and s.k[c]<=r<s.n) or s.A[r,c]<s.cm[max(0,r-3),c]-30:return []
            e+=[round(u,4),round(float(s.A[r,c]))]
        return [e]
    def image(s):
        zs=np.linspace(s.hi,s.lo,s.H);g=np.zeros((s.H,s.W),np.uint8);m=g.copy()
        for c in range(s.W):
            i=np.searchsorted(s.cm[:,c],zs);ok=i<s.n;i=np.minimum(i,s.n-1);g[:,c]=np.where(i<=s.k[c]+1,95,s.S[i,c]*255);m[:,c]=ok*255
        return Image.merge('LA',(Image.fromarray(g),Image.fromarray(m)))
def uri(im,f='PNG',**k):b=io.BytesIO();im.save(b,f,optimize=True,**k);return f'data:image/{f.lower()};base64,'+base64.b64encode(b.getvalue()).decode()
def group(fn):
    o={}
    for d,n,l in RUNS:
        q=fn(l)
        if q:o.setdefault((d,n),[]).extend(q)
    return [[d,n,q] for (d,n),q in sorted(o.items())]

def front(v,bands):
    return {'top':v.hi,'bottom':v.lo,'src':uri(v.image()),'runs':group(v.line),'lifts':[[n,q] for n,l in LIFTS for q in [v.lift(l)] if q],'bands':[round(v.at(*b)[0],3) for b in bands]}
val=View(45.462,6.448,180,-4060,4060,-5600,5400,1320,2820);val.valley(-5000,1100)
sfl=View(45.424,6.377,50,-3900,3300,-5600,5200,1400,2800)
views={'valmorel':front(val,[(45.433,6.449),(45.440,6.443),(45.458,6.441)]),'longchamp':front(sfl,[(45.4439,6.3586),(45.4185,6.3805),(45.418,6.366)])}

# ---- overhead map of the whole domain
mw,me,mn,ms=6.338,6.468,45.5035,45.3975;(ax,ay),(bx,by)=px(mn,mw),px(ms,me);W=900;H=round(W*(by-ay)/(bx-ax))
Y,X=np.mgrid[0:H,0:W];P=[ay+(Y+.5)*(by-ay)/H,ax+(X+.5)*(bx-ax)/W]
sh=map_coordinates(shade(-.55,-.55,.63),P,order=1);hh=map_coordinates(A,P,order=1)
flat=lambda la,lo:((px(la,lo)[0]-ax)/(bx-ax),(px(la,lo)[1]-ay)/(by-ay))
def plan(l):return [[round(v,4) for a,b in LineString([(u*W,v*H) for u,v in(flat(la,lo) for lo,la in l)]).simplify(.6).coords for v in(a/W,b/H)]]
views['map']={'w':W,'h':H,'src':uri(Image.fromarray((sh*255).astype(np.uint8)),'JPEG',quality=82),'low':500,'high':2900,
  'height':uri(Image.fromarray(np.clip((hh-500)/2400*255,0,255).astype(np.uint8)).resize((W//2,H//2)),'JPEG',quality=92),
  'runs':group(plan),'lifts':[[n,plan(l)] for n,l in LIFTS],'split':[round(flat(45.43,6.39)[0],3),round(flat(45.43,6.41)[0],3)],
  'places':[[n,*[round(v,4) for v in flat(la,lo)],a] for n,la,lo,a in(('Valmorel',45.4595,6.442,0),('Saint-François-Longchamp',45.4165,6.3635,1),('Combelouvière',45.499,6.4547,-1),('Celliers',45.479,6.4213,-1),('Col de la Madeleine',45.4347,6.3758,-1))]}
open(OUT,'w').write('// Built by tools/build-terrain.py. Terrain: Terrarium tiles, AWS Open Data. Pistes and lifts: (c) OpenStreetMap contributors, ODbL 1.0, via Overture Maps '+REL+'.\n// Front views: one picture row = one true altitude. runs: [0 green 1 blue 2 red 3 black, name, [[x, altitude or y, ...]]].\nwindow.TERRAIN='+json.dumps(views,ensure_ascii=False,separators=(',',':'))+';\n')
for k,v in views.items():
    print(k,'run lines',sum(len(q) for *_,q in v['runs']),'lifts',len(v['lifts']),v.get('bands'))
    if k!='map':
        im=Image.open(io.BytesIO(base64.b64decode(v['src'].split(',')[1])));bg=Image.new('RGB',im.size,(110,160,220));bg.paste(im.convert('RGB'),mask=im.split()[1]);bg.save(f'{CACHE}/{k}.png')
print(len(RUNS),'runs in the domain',len(LIFTS),'lifts',os.path.getsize(OUT)//1024,'KB')
