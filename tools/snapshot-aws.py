"""Builds data/snapshot.js from Open-Meteo's public files on AWS Open Data, without using the API.
Same shape as the API responses, for when the API is out of reach.  pip install numpy requests omfiles fsspec
    python3 tools/snapshot-aws.py
"""
import re,os,tempfile,threading,requests,omfiles
from fsspec.spec import AbstractFileSystem
import json,time,numpy as np,datetime as dt,zoneinfo
from concurrent.futures import ThreadPoolExecutor
B='https://openmeteo.s3.amazonaws.com/';_l=threading.local()
def sess():
    if not hasattr(_l,'s'):_l.s=requests.Session();_l.s.mount('https://',requests.adapters.HTTPAdapter(max_retries=requests.adapters.Retry(5,backoff_factor=.5)))
    return _l.s
def ls(b,prefix):
    t=sess().get(b,params={'list-type':2,'prefix':prefix},timeout=30).text
    return re.findall(r'<Key>([^<]*)</Key>.*?<Size>(\d+)',t)
class FS(AbstractFileSystem):
    cachable=False
    def info(s,path,**k):return {'name':path,'size':int(sess().head(path,timeout=30).headers['content-length']),'type':'file'}
    def size(s,path):return s.info(path)['size']
    def cat_file(s,path,start=None,end=None,**k):
        r=sess().get(path,headers={'Range':f'bytes={start}-{end-1}'},timeout=40)
        if r.status_code!=206:raise IOError(r.status_code)
        return r.content
fs=FS()
TZ=zoneinfo.ZoneInfo('Europe/Paris');now=dt.datetime.now(TZ);today=now.date()
ts=lambda d,h=0:int(dt.datetime(d.year,d.month,d.day,h,tzinfo=TZ).timestamp()//3600)  # hours since epoch
day=dt.timedelta(days=1)
# altitude, latitude, longitude: keep in step with js/config.js
BANDS=[(z,45.440,6.443) for z in(2400,1900,1400)]+[(z,45.4185,6.3805) for z in(2500,1900,1650)]
G={'arome':('meteofrance_arome_france0025',37.5,-12.0,.025,.025,108,1),'arpege':('meteofrance_arpege_europe',20.,-32.,.1,.1,186,1),
   'ecmwf':('ecmwf_ifs025',-90.,-180.,.25,.25,104,3),'era5':('copernicus_era5',-90.,-180.,.25,.25,504,1),'gfs':('ncep_gfs013',None,-180.,None,.1171875,481,1),
   'icon':('dwd_icon_eu_native',None,None,None,None,193,1),'icong':('dwd_icon_global_native',None,None,None,None,253,1)}
cache={}
def fo(p):
    if p not in cache:
        if p.endswith('coordinates.om'): # read in full, so fetch it whole
            f=os.path.join(tempfile.mkdtemp(),'c.om');open(f,'wb').write(sess().get(B+p,timeout=60).content);cache[p]=omfiles.OmFileReader.from_path(f)
        else: cache[p]=omfiles.OmFileReader.from_fsspec(fs,B+p)
    return cache[p]
have={}
def exists(m,v):
    if (m,v) not in have: have[m,v]={k.split('/')[-1] for k,_ in ls(B,f'data/{m}/{v}/')}
    return have[m,v]
cell={}
def loc(g,la,lo):
    m,y0,x0,dy,dx,_,_=G[g]
    if (g,la,lo) in cell:return cell[g,la,lo]
    if g in('icon','icong'):
        c=fo(f'data/{m}/static/coordinates.om')
        if (g,'xy') not in cell:
            ch={c.get_child_by_index(i).name:c.get_child_by_index(i) for i in range(c.num_children)};print(g,'coords',list(ch),[x.shape for x in ch.values()])
            nm=list(ch);cell[g,'xy']=(ch[[x for x in nm if 'lat' in x][0]].read_array(...).ravel(),ch[[x for x in nm if 'lon' in x][0]].read_array(...).ravel())
        a,b=cell[g,'xy'];i=int(np.argmin((a-la)**2+((b-lo)*.7)**2));print(g,'cell',a[i],b[i]);r=(i,)
    elif g=='gfs':
        sh=fo(f'data/{m}/static/HSURF.om').shape;d=2*89.912125/(sh[0]-1);r=(round((la+89.912125)/d),round((lo+180)/dx))
    else: r=(round((la-y0)/dy),round((lo-x0)/dx))
    cell[g,la,lo]=r;return r
def rd(f,ij,a,b):
    if len(ij)==1 and len(f.shape)==3: ij=(0,ij[0]) if f.shape[0]==1 else (ij[0],0)
    return f.read_array(tuple(slice(i,i+1) for i in ij)+(slice(a,b),)).ravel()
def elev(g,la,lo):
    f=fo(f'data/{G[g][0]}/static/HSURF.om');ij=loc(g,la,lo)
    if len(ij)==1 and len(f.shape)==2: ij=(0,ij[0]) if f.shape[0]==1 else (ij[0],0)
    return float(f.read_array(tuple(slice(i,i+1) for i in ij)).ravel()[0])
def series(g,v,la,lo,h0,h1):
    """hourly values for epoch-hours h0..h1-1, NaN where missing"""
    m,*_,cl,st=G[g];ij=loc(g,la,lo);n0=h0//st-2;n1=h1//st+3;out=np.full(n1-n0,np.nan);ex=exists(m,v);jobs=[]
    for c in range(n0//cl,(n1-1)//cl+1):
        if f'chunk_{c}.om' in ex:jobs.append((f'chunk_{c}.om',c*cl,cl))
    if g=='era5':
        for y in range(1970+n0//8766,1970+n1//8760+1):
            if f'year_{y}.om' in ex:
                s=int(dt.datetime(y,1,1,tzinfo=dt.timezone.utc).timestamp()//3600);e=int(dt.datetime(y+1,1,1,tzinfo=dt.timezone.utc).timestamp()//3600);jobs.append((f'year_{y}.om',s,e-s))
    def one(j):
        nm,s,l=j;a=max(n0,s);b=min(n1,s+l)
        if a>=b:return None
        return a,rd(fo(f'data/{m}/{v}/{nm}'),ij,a-s,b-s)
    for r in EX.map(one,jobs):
        if r is not None: a,x=r;w=~np.isnan(x);seg=out[a-n0:a-n0+len(x)];seg[w]=x[w]
    if st==1:return out[2:2+h1-h0] if h0//st-2==h0-2 else None
    hrs=np.arange(h0,h1);tt=np.arange(n0,n1)*st
    if v=='precipitation' or v=='shortwave_radiation': # value covers the hours before it
        i=np.ceil(hrs/st).astype(int)-n0;x=out[i];return x/st if v=='precipitation' else x
    return np.interp(hrs,tt,out,left=np.nan,right=np.nan) if not np.isnan(out).any() else np.where(np.isnan(np.interp(hrs,tt,np.where(np.isnan(out),0,out)))|np.isnan(out[np.clip(np.ceil(hrs/st).astype(int)-n0,0,len(out)-1)]),np.nan,np.interp(hrs,tt,np.where(np.isnan(out),0,out)))
def var(g,name,la,lo,alt,h0,h1):
    if name=='temperature_2m': return series(g,name,la,lo,h0,h1)+(elev(g,la,lo)-alt)*.0065
    if name=='wind_speed_10m': return np.hypot(series(g,'wind_u_component_10m',la,lo,h0,h1),series(g,'wind_v_component_10m',la,lo,h0,h1))*3.6
    if name=='wind_direction_10m': return (np.degrees(np.arctan2(series(g,'wind_u_component_10m',la,lo,h0,h1),series(g,'wind_v_component_10m',la,lo,h0,h1)))+180)%360
    if name=='wind_gusts_10m': return series(g,name,la,lo,h0,h1)*3.6
    if name=='relative_humidity_2m' and g=='era5':
        T=series(g,'temperature_2m',la,lo,h0,h1);d=series(g,'dew_point_2m',la,lo,h0,h1);e=lambda x:np.exp(17.625*x/(243.04+x));return 100*e(d)/e(T)
    return series(g,name,la,lo,h0,h1)
EX=ThreadPoolExecutor(24);EY=ThreadPoolExecutor(12)
stamps=lambda h0,h1:[dt.datetime.fromtimestamp(h*3600,TZ).strftime('%Y-%m-%dT%H:%M') for h in range(h0,h1)]
R=lambda a,k=1:[None if np.isnan(x) else round(float(x),k) for x in a]
def blend(gs,name,b,h0,h1):
    out=np.full(h1-h0,np.nan)
    for g in gs:
        x=var(g,name,b[1],b[2],b[0],h0,h1);w=np.isnan(out);out[w]=x[w]
        if not np.isnan(out).any():break
    return out
T=time.time();VARS=['temperature_2m','relative_humidity_2m','precipitation','cloud_cover','wind_speed_10m','wind_gusts_10m','wind_direction_10m','shortwave_radiation']
for g in G:
    print(g,[(b[0],round(elev(g,b[1],b[2]))) for b in BANDS],round(time.time()-T),'s',flush=True)
h0,h1=ts(today-14*day),ts(today+11*day);s0=ts(dt.date(today.year if today.month>8 else today.year-1,10,15))
def fc(b):
    j={n:EY.submit(blend,['arome','arpege','ecmwf'],n,b,h0,h1) for n in VARS};o={'time':stamps(h0,h1),**{n:R(x.result(),2 if n=='precipitation' else 1) for n,x in j.items()}};N=[None]*(h1-h0);o['visibility']=N;o['freezing_level_height']=N
    return {'latitude':b[1],'longitude':b[2],'elevation':b[0],'hourly':o}
forecast=list(ThreadPoolExecutor(3).map(fc,BANDS));print('fc',time.time()-T)
def sn(b):
    A=['temperature_2m','relative_humidity_2m','precipitation','cloud_cover','wind_gusts_10m','shortwave_radiation'];j={n:EY.submit(var,'era5',n,b[1],b[2],b[0],s0,h0) for n in A}
    return {'latitude':b[1],'longitude':b[2],'elevation':b[0],'hourly':{'time':stamps(s0,h0),**{n:R(x.result(),2 if n=='precipitation' else 1) for n,x in j.items()}}}
season=list(ThreadPoolExecutor(3).map(sn,BANDS));print('season',time.time()-T)
MO={'meteofrance_seamless':['arome','arpege'],'ecmwf_ifs025':['ecmwf'],'icon_seamless':['icon','icong'],'gfs_seamless':['gfs']}
def mo(b):
    a,z=ts(today),ts(today+10*day);j={(n,k):EY.submit(blend,gs,n,b,a,z) for k,gs in MO.items() for n in('temperature_2m','relative_humidity_2m','precipitation')}
    return {'hourly':{'time':stamps(a,z),**{f'{n}_{k}':R(x.result(),2) for (n,k),x in j.items()}}}
models=[mo(BANDS[1]),mo(BANDS[4])];m=BANDS[1]
print('models',time.time()-T)
y=today.year if today.month>8 else today.year-1;a=dt.date(y-10,11,1);hh0,hh1=ts(a),ts(today)
t2=EY.submit(var,'era5','temperature_2m',m[1],m[2],m[0],hh0,hh1);pr=EY.submit(var,'era5','precipitation',m[1],m[2],m[0],hh0,hh1);t2,pr=t2.result(),pr.result()
days=[a+i*day for i in range((today-a).days)];ix=[ts(d)-hh0 for d in days]+[hh1-hh0]
hist={'time':[str(d) for d in days],'temperature_2m_mean':R([t2[i:j].mean() for i,j in zip(ix,ix[1:])],1),'precipitation_sum':R([pr[i:j].sum() for i,j in zip(ix,ix[1:])],1)}
raw={'fetchedAt':int(time.time()*1000),'missing':[],'via':'aws','forecast':forecast,'season':season,'models':models,'history':{'daily':hist}}
open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','data','snapshot.js'),'w').write('// Saved copy of real weather data from Open-Meteo (CC BY 4.0), shown when the live service cannot be reached. Rebuild with: npm run snapshot\nwindow.SNAPSHOT='+json.dumps(raw,separators=(',',':'))+';\n')
print('done',time.time()-T)
