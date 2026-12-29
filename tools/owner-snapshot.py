#!/usr/bin/env python3
"""Build the owner dashboard's snapshot on this PC and (optionally) upload it.

The store, Google and Stripe keys never leave this PC: this script reads them
at run time, turns the last 30 days into TOTALS ONLY (no order numbers, buyer
cities or postcodes, emails, install ids, player ids or charge ids), and posts
one JSON object to the worker's POST /v1/owner/snapshot, signed with a separate
upload secret.

Dry run by default: prints the JSON it would send (it never contains a key).

  python tools/owner-snapshot.py            # dry run
  python tools/owner-snapshot.py --send     # sign and upload

Sources (each optional; a failed source becomes {"error": "..."} and the rest
still go):
  stripe  %USERPROFILE%\\.secrets\\stripe-readonly-key.txt (restricted read-only key)
          GET /v1/charges, last 30 days: per UTC day and currency gross, refunded,
          fees, net and count; succeeded charges by card country.
  play    the Play service account key play-publish.py uses (PLAY_SA_KEY or
          ~/.secrets/homedesigner-play-sa.json), read-only on the Play bulk-report
          bucket: installs overview (device installs/uninstalls, active devices),
          store_performance country report (listing visitors, acquisitions,
          conversion) and, if the account can read it, the sales report (purchase
          count and charged amount per day and currency, purchases by country).
          Also from that bucket: the ratings overview (average rating per day
          and overall).
  search  Google Search Console for the website, read-only, same service
          account: the newest 28 finished days against the 28 before (clicks,
          impressions, average position), Google's AI answers counted apart,
          and the top searches, pages and countries. Pages only as paths.
  vitals  Google Play's Android vitals (Play Developer Reporting API),
          read-only, same service account: user-perceived freeze (ANR) and
          crash rates per day, with Google's 7-day and 28-day figures, for
          HomeDesigner and for Battle Crew.
  battlecrew  Battle Crew's own statistics for its publisher test, through the
          pull script the game's team already uses (BC_ANALYTICS_PULL names
          it; by default ../../squid-work/tools/bc-analytics-pull.py next to
          this script's folder). That script holds its own access; this one
          only reads the file it writes and keeps totals: new players per day,
          back the next day, minutes on the first day, the level funnel, ads.
          Plus Battle Crew's Google Play numbers as for "play" above.
  notes   Optional owner-notes.json beside this script (or OWNER_NOTES_FILE):
          a few lines the team keeps for the owner, and the publisher test's
          name, link and targets. See owner-notes.example.json. Only the
          fields of that example are used; anything else in the file is left
          out, and a file with the wrong shape becomes an error line on the
          dashboard without stopping the other sources. The real file names
          the publisher: it stays out of this public repository
          (tools/owner-notes.json is git-ignored).
  ads     Google Ads, read-only, through the google-ads-mcp tool environment the team's
          Ads tools already use (same service account login; GOOGLE_ADS_PY overrides the
          interpreter path): spend, clicks, impressions and conversions per UTC day for
          the last 30 days, plus totals per campaign. In this account every conversion
          is the HomeDesigner Android install action. Money in the account currency.

Upload secret: the file named by --secret-file or OWNER_SNAPSHOT_SECRET_FILE
(default %USERPROFILE%\\.secrets\\hd-owner-snapshot-secret.txt). The same value
is the worker secret OWNER_SNAPSHOT_SECRET. It is never taken on the command
line and never printed.

Needs: python -m pip install --user requests google-auth

  --every-hours N   how often this is scheduled (default 24); the dashboard
                    warns when the snapshot is much older than that.
"""
import argparse
import tarfile
import csv
import datetime as dt
import hashlib
import hmac
import importlib.util
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import zipfile
from collections import defaultdict
from urllib.parse import quote

HERE = os.path.dirname(os.path.abspath(__file__))
SECRETS = os.path.join(os.path.expanduser('~'), '.secrets')
STRIPE_KEY_FILE = os.path.join(SECRETS, 'stripe-readonly-key.txt')
DEFAULT_SECRET_FILE = os.path.join(SECRETS, 'hd-owner-snapshot-secret.txt')
DEFAULT_URL = 'https://homedesigner-sync.nathanjoppich.workers.dev/v1/owner/snapshot'
PLAY_BUCKET = 'pubsite_prod_5546882976912831580'
DAYS = 30
MAX_BYTES = 64 * 1024
BC_PACKAGE = 'com.battlecrew.app'
NOTES_MAX_BYTES = 4096
# The worker refuses any key matching this; checked here first so a refusal never surprises.
FORBIDDEN_KEY = re.compile(r'install|email|order|buyer|customer', re.I)


def read_secret(path):
    with open(path, encoding='utf-8') as f:
        value = f.read().strip()
    if not value:
        raise SystemExit('Empty secret file: %s' % path)
    return value


def safe_error(exc):
    """An error message without anything that could be a key or a URL query."""
    text = '%s: %s' % (type(exc).__name__, exc)
    text = re.sub(r'(sk|rk|pk|whsec)_[A-Za-z0-9_]+', '[redacted]', text)
    return text[:200]


def day_of(ts):
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime('%Y-%m-%d')


# ---- Stripe ----------------------------------------------------------------
def stripe_totals(since):
    import requests
    key = read_secret(STRIPE_KEY_FILE)
    days = defaultdict(lambda: {'gross': 0, 'refunded': 0, 'fees': 0, 'net': 0, 'charges': 0})
    countries = defaultdict(int)
    params = {'limit': 100, 'created[gte]': int(since), 'expand[]': 'data.balance_transaction'}
    pages = 0
    while True:
        r = requests.get('https://api.stripe.com/v1/charges', params=params, auth=(key, ''), timeout=60)
        if r.status_code != 200:
            raise RuntimeError('Stripe answered %d' % r.status_code)
        page = r.json()
        for c in page.get('data', []):
            if c.get('status') != 'succeeded' or not c.get('paid'):
                continue
            bt = c.get('balance_transaction') if isinstance(c.get('balance_transaction'), dict) else None
            # Gross in the charge currency; fees and net in the settlement currency.
            g = days[(day_of(c['created']), c.get('currency', '?'))]
            g['gross'] += int(c.get('amount') or 0)
            g['refunded'] += int(c.get('amount_refunded') or 0)
            g['charges'] += 1
            if bt:
                s = days[(day_of(c['created']), bt.get('currency', '?'))]
                s['fees'] += int(bt.get('fee') or 0)
                s['net'] += int(bt.get('net') or 0)
            card = ((c.get('payment_method_details') or {}).get('card') or {})
            countries[card.get('country') or 'unknown'] += 1
        pages += 1
        if not page.get('has_more') or not page.get('data') or pages >= 50:
            break
        params['starting_after'] = page['data'][-1]['id']
    return {
        'unit': 'minor currency units (cents); gross/refunded in charge currency, fees/net in settlement currency',
        'days': [dict(date=d, currency=cur, **v) for (d, cur), v in sorted(days.items())],
        'chargesByCardCountry': dict(sorted(countries.items(), key=lambda kv: -kv[1])),
    }


# ---- Google Play -----------------------------------------------------------
def play_publish():
    sys.dont_write_bytecode = True  # no __pycache__ left in tools/
    spec = importlib.util.spec_from_file_location('play_publish', os.path.join(HERE, 'play-publish.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # import only: main() is behind __name__ == '__main__'
    return module


def google_session(scope):
    """A read-only session for one Google scope, from the Play service account key."""
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account
    pp = play_publish()
    if not os.path.exists(pp.KEY):
        raise RuntimeError('no Play service account key (set PLAY_SA_KEY)')
    creds = service_account.Credentials.from_service_account_file(pp.KEY, scopes=[scope])
    return AuthorizedSession(creds)


def play_session():
    return google_session('https://www.googleapis.com/auth/devstorage.read_only'), play_publish().PACKAGE


_GCS_CACHE = {}


def gcs_get(session, name):
    # The monthly sales file holds every app of the account: fetch it once a run.
    if name not in _GCS_CACHE:
        _GCS_CACHE[name] = _gcs_get(session, name)
    return _GCS_CACHE[name]


def _gcs_get(session, name):
    url = 'https://storage.googleapis.com/storage/v1/b/%s/o/%s' % (PLAY_BUCKET, quote(name, safe=''))
    r = session.get(url, params={'alt': 'media'}, timeout=120)
    if r.status_code == 404:
        return None
    if r.status_code != 200:
        raise RuntimeError('%s answered %d' % (name.split('/')[0], r.status_code))
    return r.content


def csv_rows(data):
    for enc in ('utf-16', 'utf-8-sig', 'latin-1'):
        try:
            text = data.decode(enc)
            break
        except UnicodeError:
            continue
    return list(csv.DictReader(io.StringIO(text)))


def num(value):
    try:
        return float(str(value).replace(',', '').strip() or 0)
    except ValueError:
        return 0.0


def num_or_none(value):
    """A number, or None for an empty cell or Play's "NA"."""
    try:
        return float(str(value).replace(',', '').strip())
    except ValueError:
        return None


def months_covering(since_day):
    today = dt.datetime.now(dt.timezone.utc).date()
    out, d = [], since_day.replace(day=1)
    while d <= today:
        out.append(d.strftime('%Y%m'))
        d = (d.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    return out


def play_totals(since, package=None):
    session, own_package = play_session()
    package = package or own_package
    since_day = dt.datetime.fromtimestamp(since, dt.timezone.utc).date()
    first = since_day.isoformat()
    days = defaultdict(dict)
    sales_days = defaultdict(lambda: {'purchases': 0, 'refunds': 0, 'charged': 0.0})
    sales_countries = defaultdict(int)
    notes = []
    for month in months_covering(since_day):
        data = gcs_get(session, 'stats/installs/installs_%s_%s_overview.csv' % (package, month))
        for row in csv_rows(data) if data else []:
            if row.get('Date', '') < first:
                continue
            days[row['Date']].update({
                'newDevices': int(num(row.get('Daily Device Installs'))),
                'lostDevices': int(num(row.get('Daily Device Uninstalls'))),
                'newUsers': int(num(row.get('Daily User Installs'))),
                'lostUsers': int(num(row.get('Daily User Uninstalls'))),
                'activeDevices': int(num(row.get('Active Device Installs'))),
            })
        data = gcs_get(session, 'stats/store_performance/store_performance_%s_%s_country.csv' % (package, month))
        listing = defaultdict(lambda: [0.0, 0.0])
        for row in csv_rows(data) if data else []:
            if row.get('Date', '') < first:
                continue
            listing[row['Date']][0] += num(row.get('Store listing visitors'))
            listing[row['Date']][1] += num(row.get('Store listing acquisitions'))
        for d, (visitors, acquisitions) in listing.items():
            days[d].update({
                'listingVisitors': int(visitors),
                'listingAcquisitions': int(acquisitions),
                'listingConversion': round(acquisitions / visitors, 4) if visitors else None,
            })
        data = gcs_get(session, 'stats/ratings/ratings_%s_%s_overview.csv' % (package, month))
        for row in csv_rows(data) if data else []:
            if row.get('Date', '') < first:
                continue
            day_rating, all_rating = num_or_none(row.get('Daily Average Rating')), num_or_none(row.get('Total Average Rating'))
            # Stars run from 1 to 5; Play writes 0 on a day nobody rated.
            if day_rating is not None and day_rating >= 1:
                days[row['Date']]['ratingDay'] = round(day_rating, 2)
            if all_rating is not None and all_rating >= 1:
                days[row['Date']]['ratingAll'] = round(all_rating, 3)
        try:
            data = gcs_get(session, 'sales/salesreport_%s.zip' % month)
        except RuntimeError as exc:
            notes.append('sales report unavailable (%s)' % exc)
            data = None
        if data:
            z = zipfile.ZipFile(io.BytesIO(data))
            for name in z.namelist():
                for row in csv_rows(z.read(name)):
                    if row.get('Package ID') != package:
                        continue
                    d = (row.get('Order Charged Date') or '')[:10]
                    if d < first:
                        continue
                    key = (d, (row.get('Currency of Sale') or '?').upper())
                    status = (row.get('Financial Status') or '').lower()
                    if 'refund' in status:
                        sales_days[key]['refunds'] += 1
                        continue
                    sales_days[key]['purchases'] += 1
                    sales_days[key]['charged'] += num(row.get('Charged Amount'))
                    sales_countries[row.get('Country of Buyer') or 'unknown'] += 1
    return {
        'days': [dict(date=d, **v) for d, v in sorted(days.items())],
        'sales': {
            'unit': 'major currency units, as charged (Play sales report; tax included where Play includes it)',
            'days': [dict(date=d, currency=cur, purchases=v['purchases'], refunds=v['refunds'],
                          charged=round(v['charged'], 2)) for (d, cur), v in sorted(sales_days.items())],
            'purchasesByCountry': dict(sorted(sales_countries.items(), key=lambda kv: -kv[1])),
        },
        'notes': notes,
    }


# ---- App Store ----------------------------------------------------------------
# Apple's own daily reports, fetched by the "ASC stats" GitHub workflow (the App Store Connect key lives
# only there). The workflow encrypts them; the key to open them stays in ASC_DIR on this PC.
ASC_DIR = os.environ.get('ASC_STATS_DIR') or r'C:\Projects\DeepBlue\claude-work\asc-stats'
ASC_REPO = 'JustLinkIt1/Homedesigner-free'
ASC_WORKFLOW = 'asc-stats.yml'
OPENSSL = os.environ.get('OPENSSL') or r'C:\Program Files\Git\usr\bin\openssl.exe'


def gh(*args):
    out = subprocess.run(['gh', *args], capture_output=True, text=True, timeout=60)
    if out.returncode:
        raise RuntimeError('GitHub answered: %s' % (out.stderr or '').strip()[:120])
    return out.stdout


def asc_newest_run():
    runs = json.loads(gh('run', 'list', '-R', ASC_REPO, '--workflow', ASC_WORKFLOW, '--limit', '10', '--json', 'databaseId,conclusion') or '[]')
    return next((r['databaseId'] for r in runs if r['conclusion'] == 'success'), None)


def asc_fresh_run(wait_s=360):
    """Asks for a new report and waits for it; the newest finished one if that fails."""
    before = asc_newest_run()
    try:
        gh('workflow', 'run', ASC_WORKFLOW, '-R', ASC_REPO, '--ref', 'claude/asc-stats')
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return before
    end = time.time() + wait_s
    while time.time() < end:
        time.sleep(15)
        newest = asc_newest_run()
        if newest and newest != before:
            return newest
    return before


def apple_reduce(files, first):
    """{report: {file date: rows}} to one row per day. Apple sends a day again in later files: the newest one counts."""
    days = defaultdict(lambda: {'downloads': 0, 'purchases': 0, 'refunds': 0})
    proceeds = defaultdict(float)
    for report, by_file in files.items():
        newest = {}
        for name in sorted(by_file):
            for row in by_file[name]:
                newest[row.get('Date', '')] = name
        for name, rows in by_file.items():
            for row in rows:
                d = row.get('Date', '')
                if d < first or newest.get(d) != name:
                    continue
                if report == 'App_Downloads_Standard' and row.get('Download Type') == 'First-time download':
                    days[d]['downloads'] += int(num(row.get('Counts')))
                elif report == 'App_Store_Purchases_Standard':
                    n = int(num(row.get('Purchases')))
                    days[d]['purchases' if n >= 0 else 'refunds'] += abs(n)
                    proceeds[d] += num(row.get('Proceeds in USD'))
    return ({d: v for d, v in days.items()}, {d: round(v, 2) for d, v in proceeds.items() if round(v, 2)})


def apple_totals(since):
    first = dt.datetime.fromtimestamp(since, dt.timezone.utc).date().isoformat()
    run = asc_fresh_run()
    if not run:
        raise RuntimeError('no finished App Store report')
    with tempfile.TemporaryDirectory() as tmp:
        got = subprocess.run(['gh', 'run', 'download', str(run), '-R', ASC_REPO, '-n', 'asc-stats', '-D', tmp], capture_output=True, text=True, timeout=120)
        if got.returncode:
            raise RuntimeError('the App Store report could not be downloaded')
        opened = subprocess.run([OPENSSL, 'cms', '-decrypt', '-binary', '-inkey', os.path.join(ASC_DIR, 'key.pem'), '-inform', 'DER',
                                 '-in', os.path.join(tmp, 'stats.enc')], capture_output=True, timeout=60)
        if opened.returncode:
            raise RuntimeError('the App Store report could not be opened')
    files = defaultdict(dict)
    with tarfile.open(fileobj=io.BytesIO(opened.stdout), mode='r:gz') as tar:
        for member in tar:
            parts = member.name.replace('\\', '/').split('/')
            if member.isfile() and member.name.endswith('.tsv') and parts[-2] in ('App_Downloads_Standard', 'App_Store_Purchases_Standard'):
                text = tar.extractfile(member).read().decode('utf-8', 'replace')
                files[parts[-2]].setdefault(parts[-1][:10], []).extend(csv.DictReader(io.StringIO(text), delimiter='\t'))
    days, proceeds = apple_reduce(files, first)
    # Apple keeps a daily report for about a month; days already read are kept here (totals only).
    store = os.path.join(ASC_DIR, 'days.json')
    try:
        with open(store, encoding='utf-8') as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {'days': {}, 'proceeds': {}}
    days, proceeds = {**old['days'], **days}, {**old['proceeds'], **proceeds}
    with open(store, 'w', encoding='utf-8') as f:
        json.dump({'days': days, 'proceeds': proceeds}, f, sort_keys=True)
    return {
        'days': [dict(date=d, **v) for d, v in sorted(days.items()) if d >= first],
        'proceeds': [{'date': d, 'currency': 'USD', 'amount': v} for d, v in sorted(proceeds.items()) if d >= first],
        'notes': ["Apple's report starts on 14 December 2026."],
    }


# ---- Google Ads -------------------------------------------------------------
ADS_CUSTOMER = '3612076078'
ADS_PROJECT = 'homedesigner-502819'
ADS_SA_KEY = os.path.join(SECRETS, 'homedesigner-play-sa.json')
# Runs inside the google-ads-mcp environment (it has the google-ads library and the login).
# Read-only: GoogleAdsService.search only answers questions. Prints one JSON object.
ADS_QUERY_SCRIPT = r"""
import json, sys
req = json.loads(sys.stdin.read())
try:
    from ads_mcp import utils
    client = utils.get_googleads_client()
    svc = client.get_service('GoogleAdsService')
    def rows(query):
        # The same call shape as the google-ads-mcp search tool (search_stream + this parameter).
        for batch in svc.search_stream(customer_id=req['customer'], query=query + ' PARAMETERS omit_unselected_resource_names=true'):
            yield from batch.results
    cur = 'EUR'
    for r in rows('SELECT customer.currency_code FROM customer'):
        cur = r.customer.currency_code or cur
    q = ("SELECT segments.date, campaign.name, metrics.cost_micros, metrics.clicks, "
         "metrics.impressions, metrics.conversions FROM campaign "
         "WHERE segments.date BETWEEN '%s' AND '%s' AND metrics.impressions > 0" % (req['since'], req['until']))
    out = [[r.segments.date, r.campaign.name, r.metrics.cost_micros, r.metrics.clicks,
            r.metrics.impressions, r.metrics.conversions] for r in rows(q)]
    print(json.dumps({'currency': cur, 'rows': out}))
except Exception as exc:
    try:
        from google.ads.googleads.errors import GoogleAdsException
        if isinstance(exc, GoogleAdsException):
            exc = RuntimeError('; '.join(e.message for e in exc.failure.errors)[:200])
    except Exception:
        pass
    print(json.dumps({'error': '%s: %s' % (type(exc).__name__, str(exc)[:200])}))
"""


def ads_python():
    override = os.environ.get('GOOGLE_ADS_PY')
    if override:
        return override
    # A copy beside this script comes first: a tool installed from inside an app can sit in a folder only that app sees.
    beside = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ads-env', 'Scripts', 'python.exe')
    if os.path.exists(beside):
        return beside
    appdata = os.environ.get('APPDATA') or os.path.join(os.path.expanduser('~'), 'AppData', 'Roaming')
    return os.path.join(appdata, 'uv', 'tools', 'google-ads-mcp', 'Scripts', 'python.exe')


def ads_totals(since):
    import subprocess
    py = ads_python()
    if not os.path.exists(py):
        raise RuntimeError('google-ads-mcp tool environment not found (set GOOGLE_ADS_PY)')
    since_day = dt.datetime.fromtimestamp(since, dt.timezone.utc).date().isoformat()
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('ANTHROPIC', 'CLAUDE'))}
    env.update(GOOGLE_APPLICATION_CREDENTIALS=ADS_SA_KEY, GOOGLE_CLOUD_PROJECT=ADS_PROJECT, PYTHONIOENCODING='utf-8')
    p = subprocess.run([py, '-c', ADS_QUERY_SCRIPT], input=json.dumps({'customer': ADS_CUSTOMER, 'since': since_day, 'until': dt.datetime.now(dt.timezone.utc).date().isoformat()}),
                       capture_output=True, text=True, encoding='utf-8', timeout=180, env=env)
    lines = [ln for ln in (p.stdout or '').splitlines() if ln.startswith('{')]
    if not lines:
        raise RuntimeError('Google Ads query gave no answer (exit %d)' % p.returncode)
    out = json.loads(lines[-1])
    if out.get('error'):
        raise RuntimeError(out['error'])
    days = defaultdict(lambda: {'cost': 0.0, 'clicks': 0, 'impressions': 0, 'conversions': 0.0})
    campaigns = defaultdict(lambda: {'cost': 0.0, 'conversions': 0.0})
    for date, name, cost_micros, clicks, impressions, conversions in out['rows']:
        d = days[date]
        d['cost'] += cost_micros / 1e6
        d['clicks'] += int(clicks)
        d['impressions'] += int(impressions)
        d['conversions'] += float(conversions)
        c = campaigns[name]
        c['cost'] += cost_micros / 1e6
        c['conversions'] += float(conversions)
    return {
        'currency': out.get('currency') or 'EUR',
        'unit': 'account currency; conversions = the HomeDesigner Android install action',
        'days': [dict(date=d, cost=round(v['cost'], 2), clicks=v['clicks'], impressions=v['impressions'],
                      conversions=round(v['conversions'], 1)) for d, v in sorted(days.items())],
        'campaigns': [dict(name=n, cost=round(v['cost'], 2), conversions=round(v['conversions'], 1))
                      for n, v in sorted(campaigns.items(), key=lambda kv: -kv[1]['cost'])],
    }


# ---- Google Search Console ---------------------------------------------------
GSC_SITE = 'sc-domain:homedesignerapp.com'
GSC_HOST = 'homedesignerapp.com'
GSC_API = 'https://searchconsole.googleapis.com/webmasters/v3/sites/%s/searchAnalytics/query'
GSC_AI = 'GENERATIVE_AI'  # Google's AI answers, counted apart from the blue links


def gsc_rows(session, dims, start, end, scope=None, state='final', limit=25000):
    """Rows as dicts: one entry per dimension plus clicks, impressions and position (None for AI rows).
    Google sorts by clicks, most first; by date when the dimension is the date."""
    body = {'startDate': str(start), 'endDate': str(end), 'dimensions': dims, 'dataState': state,
            'type': 'web', 'rowLimit': limit}
    if scope:
        body['scope'] = scope
    r = session.post(GSC_API % quote(GSC_SITE, safe=''), json=body, timeout=60)
    if r.status_code != 200:
        raise RuntimeError('Search Console answered %d' % r.status_code)
    out = []
    for row in r.json().get('rows', []):
        item = dict(zip(dims, row.get('keys', [])))
        item.update(clicks=int(row.get('clicks') or 0), impressions=int(row.get('impressions') or 0),
                    position=row.get('position'))
        out.append(item)
    return out


def gsc_sum(rows):
    clicks, impressions = sum(r['clicks'] for r in rows), sum(r['impressions'] for r in rows)
    placed = [(r['position'], r['impressions']) for r in rows if r.get('position') is not None]
    weight = sum(n for _, n in placed)
    return {'clicks': clicks, 'impressions': impressions,
            'position': round(sum(p * n for p, n in placed) / weight, 1) if weight else None}


def gsc_path(url):
    """A page of our own site as its path; anything else is left out."""
    m = re.match(r'https?://(?:www\.)?%s(/[^?#]*)?' % re.escape(GSC_HOST), url or '')
    return (m.group(1) or '/') if m else None


def gsc_place(value):
    return None if value is None else round(float(value), 1)


def search_totals(_since):
    session = google_session('https://www.googleapis.com/auth/webmasters.readonly')
    today = dt.datetime.now(dt.timezone.utc).date()
    finished = [r['date'] for r in gsc_rows(session, ['date'], today - dt.timedelta(days=12), today)]
    if not finished:
        raise RuntimeError('Search Console has no finished days in the last 12 days')
    last = dt.date.fromisoformat(max(finished))
    start = last - dt.timedelta(days=27)
    before_start, before_end = start - dt.timedelta(days=28), start - dt.timedelta(days=1)
    by_day = {r['date']: r for r in gsc_rows(session, ['date'], start, last)}
    ai_by_day = {r['date']: r for r in gsc_rows(session, ['date'], start, last, scope=GSC_AI)}
    days = []
    for i in range(28):
        d = (start + dt.timedelta(days=i)).isoformat()
        row, ai = by_day.get(d) or {}, ai_by_day.get(d) or {}
        days.append({'date': d, 'clicks': row.get('clicks', 0), 'impressions': row.get('impressions', 0),
                     'position': gsc_place(row.get('position')),
                     'aiClicks': ai.get('clicks', 0), 'aiImpressions': ai.get('impressions', 0)})
    pages = []
    # Google sorts by clicks, and the pages that are shown a lot but far down
    # have next to none: ask for more rows than the site has pages.
    for r in gsc_rows(session, ['page'], start, last, limit=5000):
        path = gsc_path(r.get('page'))
        if path:
            pages.append({'page': path, 'clicks': r['clicks'], 'impressions': r['impressions'], 'position': gsc_place(r['position'])})
    # Seen a lot but far down: where a better place would bring the most.
    chances = sorted((p for p in pages if p['impressions'] >= 200 and (p['position'] or 0) > 15),
                     key=lambda p: -p['impressions'])[:8]
    fresh = gsc_rows(session, ['date'], last + dt.timedelta(days=1), today, state='all') if last < today else []
    return {
        'site': GSC_HOST,
        'finalDay': last.isoformat(),
        'unit': 'Google web search; position = average place in the results (1 is the top); AI = Google\'s AI answers',
        'days': days,
        'freshDays': [{'date': r['date'], 'clicks': r['clicks'], 'impressions': r['impressions']} for r in fresh if r['date'] > last.isoformat()],
        'total': gsc_sum(list(by_day.values())),
        'before': gsc_sum(gsc_rows(session, ['date'], before_start, before_end)),
        'ai': gsc_sum(list(ai_by_day.values())),
        'aiBefore': gsc_sum(gsc_rows(session, ['date'], before_start, before_end, scope=GSC_AI)),
        'queries': [{'query': r['query'], 'clicks': r['clicks'], 'impressions': r['impressions'], 'position': gsc_place(r['position'])}
                    for r in gsc_rows(session, ['query'], start, last, limit=20)],
        'pages': pages[:20],
        'chances': chances,
        'countries': [{'country': (r.get('country') or '?').upper(), 'clicks': r['clicks'], 'impressions': r['impressions'],
                       'position': gsc_place(r['position'])} for r in gsc_rows(session, ['country'], start, last, limit=12)],
    }


# ---- Android vitals (freezes and crashes) ------------------------------------
VITALS_API = 'https://playdeveloperreporting.googleapis.com/v1beta1/apps/%s/%s:query'
# Google Play's "bad behaviour" lines, 28-day user-weighted, user-perceived. An app
# above one can be shown less in the store.
VITALS_LIMITS = {'anr': 0.0047, 'crash': 0.0109}
VITALS_SETS = (('anr', 'anrRateMetricSet', 'userPerceivedAnrRate'), ('crash', 'crashRateMetricSet', 'userPerceivedCrashRate'))


def vitals_rate(value):
    return None if value in (None, '') else round(float(value), 5)


def vitals_query(session, package, metric_set, body):
    r = session.post(VITALS_API % (package, metric_set), json=body, timeout=60)
    if r.status_code != 200:
        raise RuntimeError('%s answered %d' % (metric_set, r.status_code))
    for row in r.json().get('rows', []):
        t = row.get('startTime') or {}
        date = '%04d-%02d-%02d' % (t.get('year', 0), t.get('month', 0), t.get('day', 0))
        values = {m.get('metric'): (m.get('decimalValue') or {}).get('value') for m in row.get('metrics', [])}
        version = next((d.get('stringValue') or str(d.get('int64Value') or '') for d in row.get('dimensions', [])), '')
        yield date, version, values


def vitals_app(session, package, today):
    end = today - dt.timedelta(days=1)
    point = lambda d: {'year': d.year, 'month': d.month, 'day': d.day}
    span = lambda n: {'aggregationPeriod': 'DAILY', 'startTime': point(end - dt.timedelta(days=n)), 'endTime': point(end)}
    days = defaultdict(dict)
    versions = defaultdict(dict)
    notes = []
    for key, metric_set, metric in VITALS_SETS:
        body = {'timelineSpec': span(28), 'metrics': [metric, metric + '7dUserWeighted', metric + '28dUserWeighted', 'distinctUsers']}
        for date, _, values in vitals_query(session, package, metric_set, body):
            d = days[date]
            d[key], d[key + '7'], d[key + '28'] = (vitals_rate(values.get(metric)), vitals_rate(values.get(metric + '7dUserWeighted')),
                                                   vitals_rate(values.get(metric + '28dUserWeighted')))
            if values.get('distinctUsers') not in (None, ''):
                d['users'] = int(float(values['distinctUsers']))
        try:
            body = {'timelineSpec': span(7), 'dimensions': ['versionCode'], 'metrics': [metric, 'distinctUsers']}
            for date, version, values in vitals_query(session, package, metric_set, body):
                if not version:
                    continue
                v = versions[version]
                if date >= v.get('date', ''):  # the newest day Google has for this version
                    if date > v.get('date', ''):
                        v.clear()
                    v['date'] = date
                    v[key] = vitals_rate(values.get(metric))
                    if values.get('distinctUsers') not in (None, ''):
                        v['users'] = int(float(values['distinctUsers']))
        except RuntimeError as exc:
            notes.append('by version unavailable (%s)' % exc)
    return {
        'package': package,
        'days': [dict(date=d, **v) for d, v in sorted(days.items())],
        'versions': [dict(version=code, **v) for code, v in sorted(versions.items(), key=lambda kv: -int(kv[0]) if kv[0].isdigit() else 0)][:6],
        'notes': notes,
    }


def vitals_totals(_since):
    session = google_session('https://www.googleapis.com/auth/playdeveloperreporting')
    today = dt.datetime.now(dt.timezone.utc).date()
    apps = {}
    for name, package in (('homedesigner', play_publish().PACKAGE), ('battlecrew', BC_PACKAGE)):
        try:
            apps[name] = vitals_app(session, package, today)
        except Exception as exc:  # one app failing must not hide the other
            apps[name] = {'error': safe_error(exc)}
    return {
        'unit': 'rates are fractions (0.0047 = 0.47%), user-perceived; 7 and 28 = Google\'s user-weighted averages; days are Pacific time; users is rounded by Google',
        'limits': VITALS_LIMITS,
        'apps': apps,
    }


# ---- Battle Crew -------------------------------------------------------------
def iso_day(day_number):
    return (dt.date(1970, 1, 1) + dt.timedelta(days=int(day_number))).isoformat()


def bc_pull_script():
    return os.environ.get('BC_ANALYTICS_PULL') or os.path.normpath(
        os.path.join(HERE, '..', '..', 'squid-work', 'tools', 'bc-analytics-pull.py'))


def bc_report():
    """The game's own statistics report, read through the team's pull script (which holds its own access)."""
    script = bc_pull_script()
    if not os.path.exists(script):
        raise RuntimeError('Battle Crew pull script not found (set BC_ANALYTICS_PULL)')
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(('ANTHROPIC', 'CLAUDE'))}
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, 'bc.json')
        # Its output is not passed on: it can quote the server's answer.
        p = subprocess.run([sys.executable, script, path], capture_output=True, timeout=180, env=env)
        if not os.path.exists(path):
            raise RuntimeError('Battle Crew pull wrote no file (exit %d)' % p.returncode)
        with open(path, encoding='utf-8') as f:
            return json.load(f)


def version_key(text):
    return tuple(int(n) for n in re.findall(r'\d+', str(text))[:4])


def bc_reduce(report):
    """Totals for the dashboard from the game's report. Its "pilot" block is the
    publisher test's scorecard: Android players first seen since the test began,
    Google's own test phones left out. No id is in the report; countries with
    fewer than three players are put together so that no row is one person."""
    pilot = report.get('pilot') or {}
    today = int(report.get('today') or 0)
    count = lambda v: int(v or 0)
    by_day_country = {count(d.get('day')): d for d in pilot.get('byDayCountry') or []}
    days, final = [], {'cohort': 0, 'returned': 0}
    for d in sorted(pilot.get('byDay') or [], key=lambda d: count(d.get('day'))):
        day = count(d.get('day'))
        # "Back the next day" is complete only once that next day is over (UTC).
        done = day <= today - 2
        if done:
            final['cohort'] += count(d.get('d1_cohort'))
            final['returned'] += count(d.get('d1_returned'))
        where = by_day_country.get(day) or {}
        days.append({'date': iso_day(day), 'players': count(d.get('installs')), 'day1Cohort': count(d.get('d1_cohort')),
                     'day1Returned': count(d.get('d1_returned')), 'day1Final': done, 'minutesAvg': d.get('minutes_avg'),
                     'finished1': count(d.get('finished_1')), 'finished2': count(d.get('finished_2')), 'adsAvg': d.get('ads_avg'),
                     'br': count(where.get('BR')), 'us': count(where.get('US'))})
    # The whole test's "back the next day". The per-day rows only reach back 14
    # first days, so the headline is the server's own figure for all test
    # players. That one counts first days up to yesterday: yesterday's players
    # are taken out again, because their next day (today) is not over yet.
    whole = next((r for r in pilot.get('retention') or [] if count(r.get('day')) == 1), None)
    if whole is not None:
        not_over = next((d for d in pilot.get('byDay') or [] if count(d.get('day')) == today - 1), {})
        final = {'cohort': max(0, count(whole.get('cohort')) - count(not_over.get('d1_cohort'))),
                 'returned': max(0, count(whole.get('returned')) - count(not_over.get('d1_returned')))}
    countries = []
    for c in pilot.get('byCountry') or []:
        row = {'players': count(c.get('installs')), 'day1Cohort': count(c.get('d1_cohort')), 'day1Returned': count(c.get('d1_returned'))}
        if row['players'] >= 3:
            countries.append(dict(country=str(c.get('country') or '?'), minutesAvg=c.get('minutes_avg'), **row))
    # Everybody else in one row, so that the table adds up to the test's players.
    # The server names only its biggest countries, so how many of the others
    # came back cannot be worked out here: that row has players only.
    rest = count(pilot.get('installs')) - sum(c['players'] for c in countries)
    if rest > 0:
        countries.append({'country': 'other', 'players': rest})
    day0, ever, totals = pilot.get('day0') or {}, pilot.get('ever') or {}, report.get('totals') or {}
    bought = next((s for s in report.get('shop') or [] if s.get('step') == 'shop-bought'), {})
    last7 = lambda rows, field: sum(count(r.get(field)) for r in rows or [] if count(r.get('day')) > today - 7)
    bridge, scramble = (report.get('holdTheBridge') or {}).get('daily'), (report.get('scramble') or {}).get('daily')
    first_versions = sorted(report.get('retentionByFirstApp') or [], key=lambda v: version_key(v.get('app')), reverse=True)[:5]
    return {
        'readAt': dt.datetime.fromtimestamp(count(report.get('generatedAt')) / 1000, dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'today': iso_day(today),
        'unit': 'players = devices, by their first day (UTC); the test block is Android only, Google\'s test phones left out',
        'test': {
            'since': iso_day(count(pilot.get('since'))),
            'players': count(pilot.get('installs')),
            'testPhonesLeftOut': count(pilot.get('labExcluded')),
            'neverStartedABattle': count((pilot.get('noBattle') or {}).get('installs')),
            'day1': final,
            'minutesMedian': day0.get('minutes_median'),
            'minutesAvg': day0.get('minutes_avg'),
            'sessionsAvgFirstDay': day0.get('sessions_avg'),
            'sawAdFirstDay': count(day0.get('saw_ad')),
            'sawAd': count(ever.get('saw_ad')),
            'adsShown': count(ever.get('ads')),
            'adsRewarded': count(ever.get('rewarded')),
            'wonABattle': count(ever.get('won_a_battle')),
            'levels': [{'level': count(l.get('level')), 'started': count(l.get('started')), 'finished': count(l.get('finished'))}
                       for l in pilot.get('levels') or []],
            'days': days,
            'countries': countries,
            'active': [{'date': iso_day(count(d.get('day'))), 'active': count(d.get('active')), 'minutesAvg': d.get('minutes_avg'),
                        'adsAvg': d.get('ads_avg')} for d in sorted(pilot.get('daily') or [], key=lambda d: count(d.get('day')))],
        },
        'all': {'players90d': count(totals.get('installs')), 'new7d': count(totals.get('new_7d')),
                'activeToday': count(totals.get('active_today')), 'active7d': count(totals.get('active_7d'))},
        'firstVersions': [{'version': str(v.get('app')), 'players': count(v.get('installs')), 'day1Cohort': count(v.get('d1_cohort')),
                           'day1Returned': count(v.get('d1_returned'))} for v in first_versions],
        'modes7d': {'bridgeRuns': last7(bridge, 'runs'), 'scrambleFlights': last7(scramble, 'flights')},
        'purchases': {'times': count(bought.get('times')), 'players': count(bought.get('installs')), 'players7d': count(bought.get('installs_7d'))},
    }


def bc_keep_days(days, path=None):
    """The game's report lists only its newest 14 first days. The days that are over
    are kept in a small file beside this tool (totals only), so that a test phase can
    still be read weeks later. What the report says now always wins over the file."""
    path = path or os.environ.get('BC_DAYS_FILE') or os.path.join(HERE, 'bc-days.json')
    kept = {}
    if os.path.exists(path):
        try:
            with open(path, encoding='utf-8') as f:
                kept = {d['date']: d for d in json.load(f)}
        except (ValueError, KeyError, TypeError) as exc:
            # A broken file is put aside, not written over: it may hold days nothing else has.
            os.replace(path, path + '.broken')
            print('bc-days.json could not be read (%s): put aside' % safe_error(exc), file=sys.stderr)
    kept.update({d['date']: d for d in days})
    rows = [kept[date] for date in sorted(kept)]
    with open(path + '.new', 'w', encoding='utf-8') as f:
        json.dump(rows, f)
    os.replace(path + '.new', path)
    return rows


def bc_phases(days, phases, today):
    """The publisher's test phases side by side. Each covers whole first days (UTC);
    a phase without an end runs until the next one starts, the last one until today."""
    out = []
    phases = sorted(phases or [], key=lambda p: p['from'])
    for i, phase in enumerate(phases):
        after = phases[i + 1]['from'] if i + 1 < len(phases) else None
        if phase['from'] > today:
            continue
        rows = [d for d in days if phase['from'] <= d['date'] <= (phase.get('until') or today) and not (after and d['date'] >= after)]
        total = lambda key, of=rows: sum(int(d.get(key) or 0) for d in of)
        over = [d for d in rows if d.get('day1Final')]

        def average(key):
            known = [d for d in rows if d.get(key) is not None and d.get('players')]
            people = sum(d['players'] for d in known)
            return round(sum(d[key] * d['players'] for d in known) / people, 1) if people else None
        row = {'name': phase['name'], 'from': phase['from'], 'players': total('players'), 'br': total('br'), 'us': total('us'),
               'day1': {'cohort': total('day1Cohort', over), 'returned': total('day1Returned', over)},
               'finished1': total('finished1'), 'finished2': total('finished2'), 'minutesAvg': average('minutesAvg'), 'adsAvg': average('adsAvg')}
        end = phase.get('until') or (after and (dt.date.fromisoformat(after) - dt.timedelta(days=1)).isoformat())
        if end and end < today:  # a phase that still runs has no end yet
            row['until'] = end
        out.append(row)
    return out


def bc_game():
    game = bc_reduce(bc_report())
    try:
        phases = ((read_notes() or {}).get('publisherTest') or {}).get('phases')
        game['test']['phases'] = bc_phases(bc_keep_days(game['test']['days']), phases, game['today'])
    except Exception as exc:  # the rest of the game's numbers must not go down with the phases
        print('Test phases left out: %s' % safe_error(exc), file=sys.stderr)
    return game


def battlecrew_totals(since):
    out = {}
    for name, fn in (('game', bc_game), ('play', lambda: play_totals(since, BC_PACKAGE))):
        try:
            out[name] = fn()
        except Exception as exc:  # the game's server and Google Play fail apart
            out[name] = {'error': safe_error(exc)}
    return out


# ---- Notes the team keeps for the owner --------------------------------------
def read_notes():
    path = os.environ.get('OWNER_NOTES_FILE') or os.path.join(HERE, 'owner-notes.json')
    if not os.path.exists(path):
        return None
    with open(path, encoding='utf-8-sig') as f:
        text = f.read()
    if len(text.encode('utf-8')) > NOTES_MAX_BYTES:
        raise RuntimeError('owner-notes.json is over %d bytes' % NOTES_MAX_BYTES)
    notes = json.loads(text)
    if not isinstance(notes, dict):
        raise RuntimeError('owner-notes.json must hold one JSON object')
    return clean_notes(notes)


def day_text(value):
    """A calendar day as 2026-12-31, or None."""
    try:
        return dt.date.fromisoformat(value).isoformat() if isinstance(value, str) and len(value) == 10 else None
    except ValueError:
        return None


def clean_notes(raw):
    """The notes file is written by hand. Only the fields the dashboard shows are
    passed on, in the shape it expects, so that a slip in the file can neither
    stop the upload (the worker refuses some key names) nor break the page.
    Raises for a file whose shape is wrong; says on stderr what it left out."""
    left_out = sorted(set(raw) - {'updated', 'watch', 'publisherTest'})
    text = lambda value, most: value.strip()[:most] if isinstance(value, str) and value.strip() else None
    out = {}
    if text(raw.get('updated'), 40):
        out['updated'] = text(raw.get('updated'), 40)
    watch = raw.get('watch')
    if watch is not None:
        if not isinstance(watch, list):
            raise RuntimeError('owner-notes.json: "watch" must be a list of notes')
        out['watch'] = []
        for i, note in enumerate(watch[:20]):
            words = text(note.get('text'), 400) if isinstance(note, dict) else None
            if not words:
                left_out.append('watch[%d] (no text)' % i)
                continue
            row = {'level': 'warn' if note.get('level') == 'warn' else 'info', 'text': words}
            if text(note.get('date'), 20):
                row['date'] = text(note.get('date'), 20)
            left_out += ['watch[%d].%s' % (i, k) for k in sorted(set(note) - {'date', 'level', 'text'})]
            out['watch'].append(row)
        left_out += ['watch[%d] (only the first 20 are shown)' % i for i in range(20, len(watch))][:1]
    test = raw.get('publisherTest')
    if test is not None:
        if not isinstance(test, dict):
            raise RuntimeError('owner-notes.json: "publisherTest" must be an object')
        row = {}
        for k in ('name', 'portal', 'status', 'resultsExpected'):
            if text(test.get(k), 300):
                row[k] = text(test.get(k), 300)
        if 'portal' in row and not row['portal'].startswith('https://'):
            left_out.append('publisherTest.portal (not an https link)')
            del row['portal']
        targets = test.get('targets')
        if isinstance(targets, dict):
            numbers = {k: float(targets[k]) for k in ('day1', 'minutesMedian')
                       if isinstance(targets.get(k), (int, float)) and not isinstance(targets.get(k), bool)}
            if numbers:
                row['targets'] = numbers
            left_out += ['publisherTest.targets.%s' % k for k in sorted(set(targets) - set(numbers))]
        if isinstance(test.get('phases'), list):
            row['phases'] = []
            for i, phase in enumerate(test['phases'][:8]):
                phase = phase if isinstance(phase, dict) else {}
                name, start, end = text(phase.get('name'), 40), day_text(phase.get('from')), day_text(phase.get('until'))
                if not name or not start or (phase.get('until') is not None and (not end or end < start)):
                    left_out.append('publisherTest.phases[%d] (needs a name, "from" and perhaps "until" as 2026-12-31)' % i)
                    continue
                row['phases'].append({'name': name, 'from': start, **({'until': end} if end else {})})
        left_out += ['publisherTest.%s' % k for k in sorted(set(test) - {'name', 'portal', 'status', 'resultsExpected', 'targets', 'phases'})]
        out['publisherTest'] = row
    if left_out:
        print('owner-notes.json: left out %s' % ', '.join(left_out), file=sys.stderr)
    return out


# ---- Snapshot --------------------------------------------------------------
def forbidden_keys(value, path=''):
    if isinstance(value, dict):
        for k, v in value.items():
            if FORBIDDEN_KEY.search(str(k)):
                yield path + '.' + str(k)
            yield from forbidden_keys(v, path + '.' + str(k))
    elif isinstance(value, list):
        for i, v in enumerate(value):
            yield from forbidden_keys(v, '%s[%d]' % (path, i))


SOURCES = (('stripe', stripe_totals), ('play', play_totals), ('apple', apple_totals), ('ads', ads_totals), ('search', search_totals),
           ('vitals', vitals_totals), ('battlecrew', battlecrew_totals))


def build_snapshot(every_hours=24, only=None):
    since = time.time() - DAYS * 86400
    snapshot = {'generatedAt': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'days': DAYS,
                'expectedEveryHours': every_hours}
    for name, fn in SOURCES:
        if only and name not in only:
            continue
        try:
            snapshot[name] = fn(since)
        except Exception as exc:  # one source failing must not stop the others
            snapshot[name] = {'error': safe_error(exc)}
    try:
        notes = read_notes()
        if notes is not None:
            snapshot['notes'] = notes
    except Exception as exc:
        snapshot['notes'] = {'error': safe_error(exc)}
    return snapshot


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--send', action='store_true', help='sign and upload (default: dry run, print only)')
    ap.add_argument('--secret-file', default=os.environ.get('OWNER_SNAPSHOT_SECRET_FILE') or DEFAULT_SECRET_FILE,
                    help='file holding the upload secret (never the secret itself)')
    ap.add_argument('--url', default=os.environ.get('OWNER_SNAPSHOT_URL') or DEFAULT_URL)
    ap.add_argument('--every-hours', type=int, default=24, help='how often this run is scheduled (the dashboard warns when a snapshot is much older)')
    ap.add_argument('--only', default='', help='dry run only: comma-separated sources to read (%s)' % ', '.join(name for name, _ in SOURCES))
    args = ap.parse_args()
    only = {name.strip() for name in args.only.split(',') if name.strip()}
    if only and args.send:
        raise SystemExit('--only is for dry runs: an upload replaces the whole snapshot')
    if only - {name for name, _ in SOURCES}:
        raise SystemExit('Unknown source in --only: %s' % ', '.join(sorted(only - {name for name, _ in SOURCES})))

    snapshot = build_snapshot(max(1, min(168, args.every_hours)), only)
    bad = list(forbidden_keys(snapshot))
    if bad:
        raise SystemExit('Refusing: snapshot has keys the worker forbids: %s' % ', '.join(bad))
    body = json.dumps(snapshot, separators=(',', ':'), sort_keys=True).encode('utf-8')
    if len(body) > MAX_BYTES:
        raise SystemExit('Refusing: snapshot is %d bytes (limit %d)' % (len(body), MAX_BYTES))

    if not args.send:
        print(json.dumps(snapshot, indent=2, sort_keys=True))
        print('\nDry run: %d bytes, not sent. Add --send to upload.' % len(body), file=sys.stderr)
        return

    import requests
    secret = read_secret(args.secret_file)
    ts = str(int(time.time()))
    signature = hmac.new(secret.encode('utf-8'), ts.encode('ascii') + b'.' + body, hashlib.sha256).hexdigest()
    r = requests.post(args.url, data=body, timeout=60, headers={
        'Content-Type': 'application/json', 'x-owner-ts': ts, 'x-owner-signature': signature,
    })
    if r.status_code == 200:
        print('Uploaded snapshot (%d bytes).' % len(body))
    else:
        # The worker answers 404 for every refusal on purpose; see src/owner.ts.
        raise SystemExit('Upload refused: HTTP %d (wrong secret, clock skew over 10 min, or OWNER_SNAPSHOT_SECRET unset)'
                         % r.status_code)


if __name__ == '__main__':
    main()
