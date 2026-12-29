"""App Store numbers for HomeDesigner from the App Store Connect Analytics Reports API.

Runs in the "ASC stats" GitHub workflow, the only place the App Store Connect API key
lives. The repository is public, so nothing here prints a number: the reports are packed
into out/stats.tgz and encrypted to tools/asc-stats/recipient.pem by the workflow. Only
report names, column names and row counts reach the log.

What it does:
1. Makes sure the app has an ONGOING report request (daily reports from now on) and a
   ONE_TIME_SNAPSHOT (history so far). Apple fills a new request within 1-2 days.
2. Downloads every DAILY instance of the reports in REPORTS (all segments, gzipped TSV)
   into out/raw/<report>/<date>-<n>.tsv.
3. Writes out/summary.json: per day, first-time downloads, redownloads, impressions,
   product page views and the same by territory.

Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, APP_ID.
"""
import csv, gzip, io, json, os, sys, time
from collections import defaultdict
from pathlib import Path

import jwt, requests

API = 'https://api.appstoreconnect.apple.com'
APP_ID = os.environ.get('APP_ID', '6845379900')
REPORTS = [
    'App Store Discovery and Engagement Standard',  # impressions, product page views
    'App Downloads Standard',  # first-time downloads, redownloads
    'App Store Installation and Deletion Standard',
    'App Sessions Standard',
    'App Store Purchases Standard',  # paid in-app purchases and proceeds
]
OUT = Path('out')


def token():
    now = int(time.time())
    return jwt.encode(
        {'iss': os.environ['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 1100, 'aud': 'appstoreconnect-v1'},
        os.environ['ASC_KEY_P8'], algorithm='ES256', headers={'kid': os.environ['ASC_KEY_ID'], 'typ': 'JWT'})


S = requests.Session()
S.headers['Authorization'] = f'Bearer {token()}'


def get_all(url, params=None):
    items = []
    while url:
        r = S.get(url if url.startswith('http') else API + url, params=params, timeout=60)
        if r.status_code >= 400:
            print('GET', url.split('?')[0], r.status_code, r.text[:300])
            r.raise_for_status()
        j = r.json()
        items += j.get('data', [])
        url, params = j.get('links', {}).get('next'), None
    return items


def ensure_requests():
    have = get_all(f'/v1/apps/{APP_ID}/analyticsReportRequests')
    kinds = {r['attributes']['accessType'] for r in have if not r['attributes'].get('stoppedDueToInactivity')}
    for kind in ('ONGOING', 'ONE_TIME_SNAPSHOT'):
        if kind in kinds:
            continue
        body = {'data': {'type': 'analyticsReportRequests', 'attributes': {'accessType': kind},
                         'relationships': {'app': {'data': {'type': 'apps', 'id': APP_ID}}}}}
        r = S.post(API + '/v1/analyticsReportRequests', json=body, timeout=60)
        print('created', kind, 'request:', r.status_code, r.text[:200] if r.status_code >= 400 else '')
        if r.ok:
            have.append(r.json()['data'])
    for r in have:
        print('request', r['id'], r['attributes'])
    return have


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def main():
    OUT.mkdir(exist_ok=True)
    reqs = ensure_requests()
    files = 0
    seen = set()
    for req in reqs:
        for rep in get_all(f"/v1/analyticsReportRequests/{req['id']}/reports"):
            name = rep['attributes']['name']
            if name not in REPORTS:
                continue
            for inst in get_all(f"/v1/analyticsReports/{rep['id']}/instances", {'filter[granularity]': 'DAILY'}):
                day = inst['attributes']['processingDate']
                key = (name, day)
                if key in seen:
                    continue
                seen.add(key)
                for n, seg in enumerate(get_all(f"/v1/analyticsReportInstances/{inst['id']}/segments")):
                    data = requests.get(seg['attributes']['url'], timeout=120).content
                    try:
                        data = gzip.decompress(data)
                    except OSError:
                        pass
                    p = OUT / 'raw' / name.replace(' ', '_') / f'{day}-{n}.tsv'
                    p.parent.mkdir(parents=True, exist_ok=True)
                    p.write_bytes(data)
                    files += 1
    print('report files:', files)
    summarise()


def summarise():
    days = defaultdict(lambda: defaultdict(float))
    terr = defaultdict(lambda: defaultdict(float))
    # Apple sends a date again in later files, corrected: per report, only the newest file counts for a date.
    files = {p: list(csv.DictReader(io.StringIO(p.read_text('utf-8', 'replace')), delimiter='\t'))
             for p in (sorted((OUT / 'raw').glob('*/*.tsv')) if (OUT / 'raw').exists() else [])}
    newest = {}
    for p, rows in files.items():
        for r in rows:
            key = (p.parent.name, r.get('Date'))
            newest[key] = max(newest.get(key, ''), p.name[:10])
    for p, rows in files.items():
        rows = [r for r in rows if newest[(p.parent.name, r.get('Date'))] == p.name[:10]]
        if not rows:
            continue
        cols = {c.lower(): c for c in rows[0]}
        print(p.parent.name, 'columns:', list(rows[0]), 'rows:', len(rows))
        date_c = cols.get('date')
        count_c = cols.get('counts') or cols.get('count') or cols.get('purchases')
        terr_c = cols.get('territory')
        if not date_c or not count_c:
            continue
        for r in rows:
            d, c, t = r[date_c], num(r[count_c]), r.get(terr_c, '') if terr_c else ''
            if p.parent.name.startswith('App_Downloads'):
                kind = (r.get(cols.get('download type', ''), '') or 'downloads').strip()
                metric = {'First-time download': 'first_time_downloads', 'Redownload': 'redownloads'}.get(kind, kind.lower().replace(' ', '_'))
            elif p.parent.name.startswith('App_Store_Discovery'):
                ev = (r.get(cols.get('event', ''), '') or 'event').strip()
                metric = {'Impression': 'impressions', 'Page view': 'product_page_views', 'Tap': 'taps'}.get(ev, ev.lower().replace(' ', '_'))
            elif p.parent.name.startswith('App_Store_Installation'):
                ev = (r.get(cols.get('event', ''), '') or 'event').strip()
                metric = {'Install': 'installs', 'Delete': 'deletions'}.get(ev, ev.lower().replace(' ', '_'))
            elif p.parent.name.startswith('App_Store_Purchases'):
                metric = 'purchases'
            else:
                metric = 'sessions'
            days[d][metric] += c
            if t:
                terr[metric + '|' + t][d] += c
    summary = {'by_day': {d: dict(m) for d, m in sorted(days.items())},
               'by_territory': {k: dict(v) for k, v in sorted(terr.items())}}
    (OUT / 'summary.json').write_text(json.dumps(summary, indent=1))
    print('summary days:', len(summary['by_day']))


if __name__ == '__main__':
    sys.exit(main())
