"""Local GeoNames city search and explicit, rate-limited online place lookup."""
import asyncio
import os
import sqlite3
import time
import unicodedata
from contextlib import closing
from pathlib import Path
from threading import Lock
from zipfile import ZipFile

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter()
directory = Path('.cache')
database = directory / 'places-v1.sqlite'
build_lock = Lock()


def normalize(text):
    text = unicodedata.normalize('NFKD', text.casefold())
    return ' '.join(''.join(c for c in text if not unicodedata.combining(c)
                            and c not in "’'ʼ").replace('-', ' ').split())


def sources():
    directory.mkdir(exist_ok=True)
    for name in ['cities500.zip', 'admin1CodesASCII.txt', 'countryInfo.txt']:
        path = directory / name
        if not path.exists():
            response = httpx.get('https://download.geonames.org/export/dump/' + name, timeout=60)
            response.raise_for_status()
            path.write_bytes(response.content)


def build_index():
    with build_lock:
        if database.exists():
            return
        sources()
        def names(file, col):
            with (directory / file).open(encoding='utf8') as stream:
                return {row[0]: row[col] for line in stream if line.strip() and not line.startswith('#')
                        for row in [line.rstrip('\n').split('\t')]}

        countries = names('countryInfo.txt', 4)
        regions = names('admin1CodesASCII.txt', 1)
        temp = database.with_suffix('.building')
        with closing(sqlite3.connect(temp)) as db:
            db.executescript("""
                DROP TABLE IF EXISTS cities;
                DROP TABLE IF EXISTS aliases;
                CREATE TABLE cities(id INTEGER PRIMARY KEY, name, region, country, code, admin, lat, lon, pop);
                CREATE TABLE aliases(alias TEXT, city INTEGER, priority INTEGER);
            """)
            with ZipFile(directory / 'cities500.zip') as archive, archive.open('cities500.txt') as rows:
                for raw in rows:
                    row = raw.decode().rstrip('\n').split('\t')
                    code, admin = row[8], row[10]
                    city = int(row[0])
                    db.execute('INSERT INTO cities VALUES (?,?,?,?,?,?,?,?,?)', (
                        city, row[1], regions.get(code+'.'+admin, ''), countries.get(code, code),
                        code, admin, float(row[4]), float(row[5]), int(row[14] or 0)))
                    primary = {normalize(row[1]), normalize(row[2])}
                    aliases = primary | {normalize(s) for s in row[3].split(',') if s}
                    db.executemany('INSERT INTO aliases VALUES (?,?,?)',
                                   ((a, city, int(a in primary)) for a in aliases if a))
            db.execute('CREATE INDEX lookup ON aliases(alias,city,priority)')
            db.commit()
        temp.replace(database)


@router.get('/api/places')
def places(q: str = Query(min_length=1, max_length=160)):
    terms = [normalize(s) for s in q.split(',') if normalize(s)]
    if not terms:
        return []
    try:
        build_index()
    except (httpx.HTTPError, OSError) as exc:
        raise HTTPException(503, 'City index unavailable') from exc
    key, *filters = terms
    with closing(sqlite3.connect(database)) as db:
        query = """
            SELECT c.name,c.region,c.country,c.lat,c.lon,c.code,c.admin
            FROM aliases a JOIN cities c ON c.id=a.city
            WHERE a.alias>=? AND a.alias<?
            GROUP BY c.id
            ORDER BY max(a.alias=?) DESC, max(a.priority) DESC, c.pop DESC, c.id
        """
        if not filters:
            query += ' LIMIT 8'
        results = []
        for name,region,country,lat,lon,code,admin in db.execute(query,(key,key+'\U0010ffff',key)):
            parts = [normalize(s) for s in (region,country,code,admin)]
            if all(any(part.startswith(f) for part in parts) for f in filters):
                label = ', '.join(dict.fromkeys(x for x in (name,region,country) if x))
                results.append(dict(label=label,lat=lat,lon=lon))
            if len(results)==8:
                break
        return results


online_lock = asyncio.Lock()
last_lookup = 0
recent = {}


@router.post('/api/places/online')
async def online(query: dict[str,str]):
    global last_lookup
    q = query.get('q','').strip()
    if not 2 <= len(q) <= 160:
        raise HTTPException(422,'Invalid location')
    endpoint = os.getenv('GEOCODER_URL','https://nominatim.openstreetmap.org/search')
    key = q.casefold()
    async with online_lock:
        if key in recent:
            return recent[key]
        await asyncio.sleep(max(0, last_lookup+1.1-time.monotonic()))
        try:
            async with httpx.AsyncClient(timeout=8) as client:
                last_lookup = time.monotonic()
                response = await client.get(endpoint, params=dict(q=q,format='jsonv2',limit=6),
                                            headers={'User-Agent':'OrbitalWatch-ImpactLab/1.0 (local interactive map)'})
                response.raise_for_status()
                data = [dict(label=x['display_name'],lat=float(x['lat']),lon=float(x['lon']))
                        for x in response.json()]
        except (httpx.HTTPError,ValueError,KeyError,TypeError) as exc:
            raise HTTPException(503,'Map search unavailable') from exc
        if len(recent)>=128:
            recent.pop(next(iter(recent)))
        recent[key] = data
        return data


if __name__ == '__main__':
    build_index()
    print(places('chicago')[:1])
