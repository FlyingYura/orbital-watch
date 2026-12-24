import asyncio, json, math, os, re, time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import TypedDict
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Query
from fastapi.staticfiles import StaticFiles
from places import router as places_router
from pydantic import BaseModel, Field
from langgraph.graph import StateGraph, START, END
from skyfield.api import EarthSatellite, load, wgs84
import numpy as np

load_dotenv()
app = FastAPI()
app.include_router(places_router)
cache = Path('.cache')
cache.mkdir(exist_ok=True)
locks = {}
utc = timezone.utc
ts = load.timescale()

async def fetch(key, url, params, ttl=1800, nasa=False, tle=False):
    path = cache / key
    async with locks.setdefault(key, asyncio.Lock()):
        if path.exists() and time.time()-path.stat().st_mtime < ttl:
            return json.loads(path.read_text())
        try:
            if nasa:
                params['api_key'] = os.getenv('NASA_KEY','DEMO_KEY')
            async with httpx.AsyncClient(timeout=12, follow_redirects=tle) as client:
                res = await client.get(url, params=params)
                res.raise_for_status()
                value = res.text if tle else res.json()
                if tle and '\n1 ' not in value:
                    raise ValueError()
                path.write_text(json.dumps(value))
                return value
        except (httpx.HTTPError,ValueError) as exc:
            print(key,type(exc).__name__,getattr(getattr(exc,'response',None),'status_code',''),flush=True)
            return None

def energy(d,v):
    # Uniform sphere, density 3000 kg/m³
    return math.pi*d**3/12*3000*(v*1000)**2/4.184e15

@app.get('/api/impact')
def impact(d:float=Query(gt=0,le=100000),v:float=Query(gt=0,le=200),
           angle:float=Query(ge=1,le=90),water:bool=False):
    mt=energy(d,v)
    coupled=mt*math.sin(math.radians(angle))**2
    return dict(mt=mt,tunguska=mt/10,crater=None if water else 1.1*coupled**.28,
                shock=7*coupled**(1/3),magnitude=(math.log10(coupled*4.184e11)-4.8)/1.5,
                # idealized energy budget in 10 km wide annulus at radius 100 km
                wave=math.sqrt(8*coupled*4.184e12/(1025*9.81*2*math.pi*1e9)) if water else None)

async def elements(obj):
    async with locks.setdefault('jpl', asyncio.Lock()):
        raw=await fetch('jpl'+obj['id'],'https://ssd-api.jpl.nasa.gov/sbdb.api',
                        dict(sstr=obj['id'],**{'full-prec':'true'}),86400)
    if raw and 'orbit' in raw:
        orbit=raw['orbit']
        el={x['name']:float(x['value']) for x in orbit['elements'] if x['value'] is not None}
        if 0<=el.get('e',2)<1 and all(k in el for k in ['a','i','om','w','ma']):
            obj['el']=[el[k] for k in ['a','e','i','om','w','ma']]+[float(orbit['epoch'])]

class Mission(TypedDict,total=False):
    start:str
    orbital:dict
    weather:dict
    briefing:str

base='https://api.nasa.gov/'
def dates(start):
    return start,str(date.fromisoformat(start)+timedelta(days=6))

async def orbital(state:Mission):
    start,end=dates(state['start'])
    data=await fetch('neo'+start,base+'neo/rest/v1/feed',dict(start_date=start,end_date=end),nasa=True)
    items=[]
    for day,rows in (data or {}).get('near_earth_objects',{}).items():
        for row in rows:
            a=next((x for x in row['close_approach_data'] if x['close_approach_date']==day and x['orbiting_body']=='Earth'),None)
            if not a: continue
            diam=row['estimated_diameter']['meters']
            d=sum(diam.values())/2
            v=float(a['relative_velocity']['kilometers_per_second'])
            km=float(a['miss_distance']['kilometers'])
            items.append(dict(name=row['name'].replace('(','').replace(')',''),id=row['id'],day=day,
                              d=d,v=v,km=km,pha=row['is_potentially_hazardous_asteroid'],mt=energy(d,v)))
    items.sort(key=lambda x:x['km'])
    top=sorted(items,key=lambda x:(not x['pha'],x['km']))
    selected=list({x['id']:x for x in items[:5]+top[:2]+sorted(items,key=lambda x:-x['d'])[:3]}.values())
    await asyncio.gather(*(elements(o) for o in selected))
    return {'orbital':dict(items=selected,count=len(items),pha=sum(x['pha'] for x in items),priority=top[0]['id'] if top else None,ok=data is not None)}

async def weather(state:Mission):
    start,end=dates(state['start'])
    kinds=['FLR','CME','GST']
    async def reports(kind):
        params=dict(startDate=start,endDate=end)
        if kind!='FLR':
            value=await fetch(kind+start,base+'DONKI/'+kind,params.copy(),nasa=True)
            if value is not None:
                return value
        return await fetch('direct'+kind+start,'https://ccmc.gsfc.nasa.gov/DONKI-API/get/'+kind,params)
    flares,cmes,storms=await asyncio.gather(*(reports(k) for k in kinds))
    kp=max((float(i['kpIndex']) for s in storms or [] for i in s['allKpIndex']),default=None)
    classes=[x['classType'] for x in flares or [] if x.get('classType')]
    peak=max(classes,key=lambda c:10**'ABCMX'.index(c[0])*float(c[1:]),default='—')
    return {'weather':dict(peak=peak,kp=kp,cme=len(cmes or []),flares=len(classes),
           status=dict(zip(kinds,[x is not None for x in (flares,cmes,storms)])))}

def commander(state:Mission):
    o,w=state['orbital'],state['weather']
    msg=f"{o['count']} Earth flybys. " if o['ok'] else 'NeoWs unavailable. '
    if o['items']:
        x=o['items'][0]
        msg+=f"Nearest is {x['name']} at {x['km']/384400:.2f} LD. "
    msg+=f"Peak flare {w['peak']}. {w['cme']} CME reports. " if w['status']['CME'] else f"Peak flare {w['peak']}. "
    msg+=('Storm activity may affect GPS and satellite operations. Aurora may reach lower latitudes.' if (w['kp'] or 0)>=5 else 'No Kp ≥ 5 in available storm reports. GPS and aurora conditions remain uncertain.')
    if w['peak'][0] in 'MX': msg+=' Radio blackouts possible during strong flares.'
    return {'briefing':msg}

builder=StateGraph(Mission)
for name,fn in [('orbital',orbital),('weather',weather),('commander',commander)]:
    builder.add_node(name+'_agent',fn)
for node in ['orbital_agent','weather_agent']:
    builder.add_edge(START,node)
builder.add_edge(['orbital_agent','weather_agent'],'commander_agent')
builder.add_edge('commander_agent',END)
graph=builder.compile()

@app.get('/api/mission')
async def mission(start:date|None=None):
    return await graph.ainvoke({'start':str(start or datetime.now(utc).date()-timedelta(days=3))})

def viewing_conditions(moment, site, satellite):
    # Low precision apparent Sun direction and cylindrical Earth shadow.
    days=moment.tt-2451545
    anomaly=math.radians(357.529+.98560028*days)
    longitude=math.radians(280.459+.98564736*days+1.915*math.sin(anomaly)+.02*math.sin(2*anomaly))
    eps=math.radians(23.439)
    sun=np.array([math.cos(longitude),math.sin(longitude)*math.cos(eps),math.sin(longitude)*math.sin(eps)])
    obs=site.at(moment).position.km
    pos=satellite.at(moment).position.km
    dark=obs@sun/np.linalg.norm(obs)<math.sin(math.radians(-6))
    sunlit=pos@sun>0 or np.linalg.norm(np.cross(pos,sun))>6378
    return bool(dark and sunlit)

@app.get('/api/traffic')
async def traffic(lat:float=Query(50.45,ge=-90,le=90),lon:float=Query(30.52,ge=-180,le=180)):
    groups=['stations','starlink','cosmos-2251-debris']
    rows=await asyncio.gather(*(fetch(g,'https://celestrak.org/NORAD/elements/gp.php',dict(GROUP=g,FORMAT='tle'),9000,tle=True) for g in groups))
    now=datetime.now(utc)
    times=ts.from_datetimes([now+timedelta(seconds=i*60) for i in range(91)])
    sats=[]
    for group,raw in zip(groups,rows):
        lines=(raw or '').strip().splitlines()
        for j in range(0,min(len(lines)-2,300),3):
            s=EarthSatellite(lines[j+1],lines[j+2],lines[j].strip(),ts)
            if abs(times[0]-s.epoch)>14: continue
            pos=s.at(times)
            if not np.isfinite(pos.position.km).all(): continue
            p=wgs84.geographic_position_of(pos[0])
            sats.append((s,pos.position.km,dict(group=group,name=s.name,lat=p.latitude.degrees,lon=p.longitude.degrees,h=p.elevation.km)))
    closest=None
    passes=[]
    for s,path,point in sats:
        if s.model.satnum!=25544: continue
        for other,track,obj in sats:
            if obj['group']=='stations': continue
            dist=np.linalg.norm(path-track,axis=0)
            idx=int(dist.argmin())
            if not closest or closest['km']>dist[idx]:
                closest=dict(name=other.name,km=float(dist[idx]),minutes=idx)
        site=wgs84.latlon(lat,lon)
        t,events=s.find_events(site,times[0],times[0]+3,altitude_degrees=10)
        for moment,event in zip(t,events):
            if event==1:
                alt=(s-site).at(moment).altaz()[0].degrees
                passes.append(dict(utc=moment.utc_iso(),alt=round(alt),visible=viewing_conditions(moment,site,s)))
    return dict(points=[p for _,_,p in sats],closest=closest,passes=passes)

class Scenario(BaseModel):
    lat:float=Field(ge=-90,le=90)
    lon:float=Field(ge=-180,le=180)
    water:bool
    d:float=Field(gt=0,le=100000)
    v:float=Field(gt=0,le=200)
    angle:int=Field(ge=1,le=90)

class Question(BaseModel):
    text:str=Field(max_length=500)
    start:date
    target:str=Field(max_length=40)
    scenario:Scenario|None=None

@app.post('/api/chat')
async def chat(q:Question):
    state=await mission(q.start)
    o=state['orbital']
    t=q.text.lower()
    target=next((x['id'] for x in o['items'] if x['name'].lower() in t),None)
    nearest = bool(re.search(r'nearest|closest|найближ', t))
    if not target and nearest and o['items'] and not re.search('risk|danger|небезпеч',t):
        target = o['items'][0]['id']
    target=target or (o['priority'] if re.search('risk|danger|небезпеч',t) else q.target)
    action='impact' if re.search('impact|what if|hit|crater|shock|simulation|scenario|впав|впаде|удар|зіткн|сценар|кратер|симуляц|океан|мор[ея]|ocean',t) else 'traffic' if re.search(r'\biss\b|мкс|debris',t) else 'weather' if re.search('gps|solar|сонц',t) else 'radar'
    location='New York' if re.search('york|йорк',t) else 'Black Sea' if re.search('black sea|чорн.{0,4} мор',t) else 'Pacific' if re.search('pacific|тих.{0,4} океан',t) else 'Kyiv' if re.search('kyiv|київ|києв',t) else None
    angle=re.search(r'\b([1-9]\d?|90)\s*(?:°|deg|град)',t)
    if angle and int(angle[1])>90:
        angle=None
    reply=state['briefing']
    obj=next((x for x in o['items'] if x['id']==target),None)
    uk=bool(re.search('[а-яіїє]',t))
    if uk:
        w=state['weather']
        reply=f"Зближень за тиждень — {o['count']}. Пік Kp — {w['kp'] or 'немає даних'}. "
        if (w['kp'] or 0)>=5:
            reply+='Під час бурі можливі збої GPS і полярне сяйво на нижчих широтах. '
    if action == 'radar' and nearest and obj and obj == o['items'][0]:
        # Keep distance, diameter and the object selected in the UI in sync.
        distance = f"{obj['km']:,.0f}"
        lunar = f"{obj['km']/384400:.2f}"
        if uk:
            reply = (f"Найближчий проліт за вибраний тиждень — {obj['name']} ({obj['day']}). "
                     f"Відстань до Землі — {distance} км ({lunar} середніх відстаней до Місяця). "
                     f"Оцінка діаметра — {obj['d']:.1f} м, відносна швидкість — {obj['v']:.2f} км/с.")
        else:
            reply = (f"The closest flyby in the selected week is {obj['name']} on {obj['day']}, "
                     f"at {distance} km ({lunar} lunar distances) from Earth, with an estimated "
                     f"diameter of {obj['d']:.1f} m and a relative speed of {obj['v']:.2f} km/s.")
        return dict(reply=reply,model='NeoWs',action=action,target=target,location=location,angle=None)
    if obj and action in ['impact','radar']:
        reply+=f" {obj['name']} · {obj['km']/384400:.2f} LD · {obj['d']:.1f} m."
    lab=q.scenario
    degrees=int(angle[1]) if angle else lab.angle if lab else 45
    if obj and action=='impact':
        same=lab and target==q.target
        d,v=(lab.d,lab.v) if same else (obj['d'],obj['v'])
        water=location in ('Black Sea','Pacific') if location else lab.water if lab else True
        site=location or (f"{lab.lat}°, {lab.lon}°" if lab else 'Black Sea')
        result=impact(d,v,degrees,water)
        state['scenario']=dict(**result,site=site,angle=degrees,diameter_m=d,speed_km_s=v,water=water)
        # Keep the displayed quantities and units identical to the lab.
        if uk:
            effect=(f"Висота хвилі на відстані 100 км ≈ {result['wave']:.2f} м" if water
                    else f"Діаметр кратера ≈ {result['crater']:.2f} км")
            reply=(f"Умовний удар · {obj['name']} · {site}\n"
                   f"Діаметр тіла {d:.2f} м, швидкість {v:.2f} км/с, кут {degrees}°.\n\n"
                   f"Енергія ≈ {result['mt']:.3f} Мт у тротиловому еквіваленті. Це приблизно {result['tunguska']:.2f} від енергії Тунгуської події.\n\n"
                   f"{effect}. Умовний радіус ударної хвилі ≈ {result['shock']:.2f} км. Сейсмічна оцінка M {result['magnitude']:.1f}.\n\n"
                   f"Реальний проліт {obj['day']} проходить на відстані {obj['km']:,.0f} км від Землі. Це навчальна симуляція без урахування руйнування в атмосфері, рельєфу та глибини води.")
        else:
            effect=(f"Wave height at 100 km ≈ {result['wave']:.2f} m" if water
                    else f"Crater diameter ≈ {result['crater']:.2f} km")
            reply=(f"Hypothetical impact · {obj['name']} · {site}\n"
                   f"Body diameter {d:.2f} m, speed {v:.2f} km/s, angle {degrees}°.\n\n"
                   f"Energy ≈ {result['mt']:.3f} Mt TNT, about {result['tunguska']:.2f} times the Tunguska reference energy.\n\n"
                   f"{effect}. Approximate shock radius ≈ {result['shock']:.2f} km. Seismic proxy M {result['magnitude']:.1f}.\n\n"
                   f"The actual flyby on {obj['day']} misses Earth by {obj['km']:,.0f} km. The exercise excludes atmospheric breakup, terrain and water depth.")
        return dict(reply=reply,model='Impact Lab',action=action,target=target,location=location,angle=degrees)
    if action=='traffic':
        data=await traffic(50.45,30.52)
        iss=next((p for p in data['points'] if p['name'].startswith('ISS ')),None)
        state['traffic']=dict(iss=iss,passes=[p for p in data['passes'] if p['visible']],closest=data['closest'],observer='Kyiv')
        if iss:
            reply=f"ISS {iss['lat']:.2f}°, {iss['lon']:.2f}° · {iss['h']:.1f} km. Kyiv · UTC\n"
            reply+='\n'.join(p['utc'] for p in state['traffic']['passes']) or ('Немає видимих піків за 72 год.' if uk else 'No visible peaks in 72 h.')
    model=os.getenv('TEXT_MODEL','qwen2.5-7b-instruct')
    used=False
    context=dict(briefing=state['briefing'],week=dates(q.start.isoformat()),weather=state['weather'],
                 priority=o['priority'],target=target,computed=reply,scenario=state.get('scenario'),
                 traffic=state.get('traffic'),objects=[{k:v for k,v in x.items() if k!='el'} for x in o['items']])
    try:
        async with httpx.AsyncClient(timeout=45) as client:
            r=await client.post(os.getenv('LMSTUDIO_URL','http://127.0.0.1:1234/v1').rstrip('/')+'/chat/completions',json=dict(model=model,max_tokens=380,temperature=.1,messages=[
                dict(role='system',content='Answer in the user language in three short paragraphs. Lead with the answer, explain the relevant numbers in plain language, and state uncertainties. Use only these data. PHA is not a collision prediction. Distinguish actual flyby from hypothetical impact. For impacts use scenario values instead of flyby parameters. Units d meters, v km/s, mt megatons TNT, shock and crater km, wave meters at 100 km. Never infer local damage or forecast GPS outages. '+json.dumps(context,ensure_ascii=False)),
                dict(role='user',content=q.text)]))
            reply=r.json()['choices'][0]['message']['content']
            used=True
    except (httpx.HTTPError,KeyError,ValueError,IndexError): pass
    return dict(reply=reply,model=model if used else 'LangGraph',action=action,target=target,location=location,angle=degrees)

if Path('web/dist').exists():
    app.mount('/',StaticFiles(directory='web/dist',html=True))
